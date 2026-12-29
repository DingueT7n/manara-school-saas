from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('school', '0014_webhooks')]
    operations = [migrations.AddField(model_name='configuration', name='quota_alert_state', field=models.JSONField(default=dict))]
