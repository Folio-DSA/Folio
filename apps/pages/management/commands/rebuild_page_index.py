from django.core.management.base import BaseCommand

from apps.pages.index import snapshot


class Command(BaseCommand):
    help = "Rebuild the published page index"

    def handle(self, **options):
        self.stdout.write(
            f"Indexed {len(snapshot(force=True)['versions'])} published pages."
        )
