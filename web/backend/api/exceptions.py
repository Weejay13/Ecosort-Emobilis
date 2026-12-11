"""Typed application errors and the DRF exception handler.

Every error carries a stable machine code, matching the original API's
``{error, code, details?}`` envelope so the web client can render messages and
branch on codes without parsing prose.
"""

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler


class ApiError(Exception):
    def __init__(self, message: str, code: str = 'bad_request', status_code: int = 400, details=None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details

    @classmethod
    def bad_request(cls, message: str, details=None) -> 'ApiError':
        return cls(message, 'bad_request', 400, details)

    @classmethod
    def not_found(cls, message: str) -> 'ApiError':
        return cls(message, 'not_found', 404)

    @classmethod
    def forbidden(cls, message: str, code: str = 'forbidden') -> 'ApiError':
        return cls(message, code, 403)

    @classmethod
    def conflict(cls, code: str, message: str) -> 'ApiError':
        return cls(message, code, 409)

    @classmethod
    def internal(cls, message: str, details=None) -> 'ApiError':
        return cls(message, 'internal', 500, details)


def ecosort_exception_handler(exc, context):
    if isinstance(exc, ApiError):
        body = {'error': exc.message, 'code': exc.code}
        if exc.details is not None:
            body['details'] = exc.details
        return Response(body, status=exc.status_code)

    response = drf_exception_handler(exc, context)
    if response is None:
        return None

    detail = response.data
    if isinstance(detail, dict) and 'detail' in detail and len(detail) == 1:
        message = str(detail['detail'])
        details = None
    else:
        message = 'Request body failed validation'
        details = detail

    code = 'bad_request'
    if response.status_code == status.HTTP_401_UNAUTHORIZED:
        code = 'unauthorized'
    elif response.status_code == status.HTTP_403_FORBIDDEN:
        code = 'forbidden'
    elif response.status_code == status.HTTP_404_NOT_FOUND:
        code = 'not_found'
    elif response.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
        code = 'rate_limited'

    body = {'error': message, 'code': code}
    if details is not None:
        body['details'] = details
    response.data = body
    return response
