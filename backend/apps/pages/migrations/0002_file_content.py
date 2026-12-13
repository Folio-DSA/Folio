from django.db import migrations


def export(apps, schema_editor):
    from apps.pages.index import editing, snapshot

    pages = apps.get_model("pages", "Page").objects.all()
    batches = apps.get_model("pages", "ImportBatch").objects.all()
    if not pages.exists() and not batches.exists():
        return
    with editing() as data:
        for page in pages:
            key = str(page.pk)
            row = dict(
                id=key,
                title=page.title,
                text=page.text,
                status=page.status,
                updatedAt=page.updated_at.isoformat(),
                createdAt=page.created_at.isoformat(),
                updatedBy=page.updated_by_id,
                createdBy=page.created_by_id,
                version=page.version,
            )
            if data["records"].setdefault(key, row) != row:
                raise ValueError("Conflicting file record " + key)
            data["views"].setdefault(key, page.view_count)
        for batch in batches:
            data["batches"][batch.digest] = batch.count
    snapshot(force=True)


class Migration(migrations.Migration):
    dependencies = [("pages", "0001_initial")]
    operations = [
        migrations.RunPython(export),
        migrations.DeleteModel("ImportBatch"),
        migrations.DeleteModel("Page"),
    ]
