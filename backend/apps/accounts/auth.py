from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import BasePermission


class Session(SessionAuthentication):
    def authenticate_header(self, request):
        return "Session"


def allowed(user):
    return (
        user.is_authenticated
        and user.is_active
        and (user.is_superuser or user.groups.filter(name="Staff").exists())
    )


class Staff(BasePermission):
    def has_permission(self, request, view):
        return allowed(request.user)
