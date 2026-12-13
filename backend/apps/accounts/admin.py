from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied


def admins():
    return User.objects.filter(is_active=True, is_superuser=True, is_staff=True)


admin.site.unregister(User)


@admin.register(User)
class ProtectedUserAdmin(UserAdmin):
    def save_model(self, request, obj, form, change):
        if change and not (obj.is_active and obj.is_superuser and obj.is_staff):
            if (
                admins().filter(pk=obj.pk).exists()
                and not admins().exclude(pk=obj.pk).exists()
            ):
                raise PermissionDenied("Keep at least one active administrator.")
        super().save_model(request, obj, form, change)

    def has_delete_permission(self, request, obj=None):
        if obj and admins().filter(pk=obj.pk).exists() and admins().count() == 1:
            return False
        return super().has_delete_permission(request, obj)

    actions = None
