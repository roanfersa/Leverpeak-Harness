"""Exception hierarchy for Revo SDK."""

from typing import Any, Dict, Optional


class RevoError(Exception):
    """Base exception for all Revo SDK errors."""

    def __init__(
        self,
        message: str,
        code: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ):
        super().__init__(message)
        self.message = message
        self.code = code
        self.details = details or {}

    def __str__(self) -> str:
        if self.code:
            return f"[{self.code}] {self.message}"
        return self.message


class ConnectionError(RevoError):
    """Connection to Revo service failed."""

    pass


class AuthenticationError(RevoError):
    """Authentication failed (invalid token or credentials)."""

    pass


class TaskError(RevoError):
    """Base exception for task-related errors."""

    pass


class TaskNotFoundError(TaskError):
    """Task does not exist."""

    pass


class TaskTimeoutError(TaskError):
    """Task exceeded timeout."""

    pass


class TaskCancelledError(TaskError):
    """Task was cancelled."""

    pass


class SessionError(RevoError):
    """Base exception for session-related errors."""

    pass


class SessionNotFoundError(SessionError):
    """Session does not exist."""

    pass


class SessionExpiredError(SessionError):
    """Session has expired."""

    pass


class ValidationError(RevoError):
    """Invalid parameters provided."""

    pass

class PermissionDeniedError(RevoError):
    """Forbidden (authorization) error."""

    pass

class RateLimitError(RevoError):
    """Too many requests / rate limited."""

    pass

class ServerError(RevoError):
    """Upstream server error (5xx)."""

    pass

class TemplateError(RevoError):
    """Base exception for template-related errors."""

    pass


class TemplateNotFoundError(TemplateError):
    """Template does not exist."""

    pass
