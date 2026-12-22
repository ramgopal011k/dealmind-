from dataclasses import dataclass
from threading import Lock
from time import monotonic
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient, decode, get_unverified_header
from jwt.exceptions import InvalidTokenError, PyJWKClientConnectionError, PyJWTError

from .schemas.account import Account, validate_iana_timezone


ALGORITHMS = {"ES256", "RS256"}
bearer = HTTPBearer(auto_error=False)


def _clean_text(value: object, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    return cleaned[:limit] if cleaned else None


@dataclass(frozen=True)
class VerifiedUser:
    id: UUID
    email: str | None = None
    full_name: str | None = None
    company_name: str | None = None


class TokenVerifier:
    def __init__(self, project_url: str):
        self.issuer = f"{project_url.rstrip('/')}/auth/v1"
        self.keys = PyJWKClient(f"{self.issuer}/.well-known/jwks.json", lifespan=300, timeout=4)
        self._refresh_after = 0.0
        self._lock = Lock()

    def verify(self, token: str) -> VerifiedUser:
        if len(token) > 16_384:
            raise InvalidTokenError
        header = get_unverified_header(token)
        algorithm, kid = header.get("alg"), header.get("kid")
        if not isinstance(algorithm, str) or algorithm not in ALGORITHMS:
            raise InvalidTokenError
        if not isinstance(kid, str) or not kid or len(kid) > 200:
            raise InvalidTokenError

        with self._lock:
            key = self.keys.match_kid(self.keys.get_signing_keys(), kid)
            if key is None and monotonic() >= self._refresh_after:
                self._refresh_after = monotonic() + 30
                key = self.keys.match_kid(self.keys.get_signing_keys(refresh=True), kid)
        if key is None or key.algorithm_name != algorithm:
            raise InvalidTokenError
        claims = decode(
            token, key.key, algorithms=[algorithm], issuer=self.issuer, audience="authenticated",
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
        if claims.get("role") != "authenticated" or claims.get("is_anonymous", False) is not False:
            raise InvalidTokenError
        metadata = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
        return VerifiedUser(
            id=UUID(claims["sub"]),
            email=_clean_text(claims.get("email"), 320),
            # Cosmetic defaults only when creating a fresh personal workspace;
            # workspace_id, role, and active status are never read from claims.
            full_name=_clean_text(metadata.get("full_name") or metadata.get("name"), 200),
            company_name=_clean_text(metadata.get("company_name") or metadata.get("company"), 200),
        )

    def subject(self, token: str) -> UUID:
        return self.verify(token).id


def current_account(
    request: Request,
    credential: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Account:
    unauthenticated = HTTPException(
        status_code=401, detail="Authentication required", headers={"WWW-Authenticate": "Bearer"},
    )
    verifier = request.app.state.token_verifier
    if credential is None or verifier is None:
        raise unauthenticated
    try:
        user = verifier.verify(credential.credentials)
    except PyJWKClientConnectionError:
        raise HTTPException(status_code=503, detail="Sign-in is temporarily unavailable") from None
    except (PyJWTError, ValueError, TypeError, AttributeError):
        raise unauthenticated from None
    database = request.app.state.database
    account = database.active_account(user.id)
    if account is None and request.app.state.allow_self_signup:
        if not user.email or "@" not in user.email:
            raise HTTPException(
                status_code=403, detail="A valid email address is required to create a workspace"
            )
        raw_tz = request.headers.get("X-Workspace-Timezone", "")
        workspace_timezone = "UTC"
        if raw_tz.strip():
            try:
                workspace_timezone = validate_iana_timezone(raw_tz)
            except ValueError:
                workspace_timezone = "UTC"
        account = database.provision_account(user, timezone=workspace_timezone)
    if account is None:
        raise HTTPException(status_code=403, detail="Your workspace access is not active")
    return account


AccountDependency = Annotated[Account, Depends(current_account)]
