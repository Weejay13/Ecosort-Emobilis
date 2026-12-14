from django.db import migrations

OLD_TO_NEW = {
    '0x00000000000000000000000000000000000000aa': '0xEfaBe6ceaAC902c03ebe941b6e385ef3d087a240',
    '0x00000000000000000000000000000000000000bb': '0x70e0004C168f790d1Cb13C513A88509dfd564BcB',
    '0x00000000000000000000000000000000000000cc': '0x3031952f55785A66dA92D471cB2516B4ce05fddf',
    '0x00000000000000000000000000000000000000dd': '0x49A70C16Feb218C3FA998009154a0FB8A141c0DD',
}


def forwards(apps, schema_editor):
    User = apps.get_model('api', 'User')
    for old, new in OLD_TO_NEW.items():
        User.objects.filter(is_demo=True, wallet_address__iexact=old).update(wallet_address=new)


def backwards(apps, schema_editor):
    User = apps.get_model('api', 'User')
    for old, new in OLD_TO_NEW.items():
        User.objects.filter(is_demo=True, wallet_address__iexact=new).update(wallet_address=old)


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0003_alter_mpesapayout_idempotency_key_and_more'),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
