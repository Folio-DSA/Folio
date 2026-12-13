from django.contrib import auth
from django.contrib.auth.forms import PasswordChangeForm
from django.middleware.csrf import get_token
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.accounts.auth import Session

from .auth import Staff, allowed


def identity(request):
    user = request.user
    return Response(
        {
            "csrf": get_token(request),
            "authenticated": allowed(user),
            "username": user.get_username() if allowed(user) else None,
            "admin": user.is_superuser,
        }
    )


@api_view(["GET"])
def session(request):
    return identity(request)


@api_view(["POST"])
def login(request):
    Session().enforce_csrf(request)
    if not isinstance(request.data, dict):
        return Response({"detail": "Expected username and password."}, status=400)
    username, password = request.data.get("username"), request.data.get("password")
    user = (
        auth.authenticate(request, username=username, password=password)
        if (isinstance(username, str) and isinstance(password, str))
        else None
    )
    if not user or not allowed(user):
        return Response({"detail": "Invalid staff username or password."}, status=401)
    auth.login(request, user)
    return identity(request)


@api_view(["POST"])
def logout(request):
    Session().enforce_csrf(request)
    auth.logout(request)
    return identity(request)


@api_view(["POST"])
@permission_classes([Staff])
def change_password(request):
    form = PasswordChangeForm(request.user, request.data)
    if not form.is_valid():
        return Response(
            {
                "detail": " ".join(
                    msg for errors in form.errors.values() for msg in errors
                )
            },
            status=400,
        )
    auth.update_session_auth_hash(request, form.save())
    return identity(request)
