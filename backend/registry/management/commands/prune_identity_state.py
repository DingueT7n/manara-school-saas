import time
from django.core.management.base import BaseCommand
from django.utils import timezone
from registry.models import AuthCounter, Selection


class Command(BaseCommand):
    help = "Discard expired login challenges and obsolete five-minute throttle windows."

    def handle(self, **options):
        Selection.objects.filter(expires__lte=timezone.now()).delete()
        AuthCounter.objects.filter(window__lt=int(time.time()) // 300 - 1).delete()
