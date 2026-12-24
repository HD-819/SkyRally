from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
files = ['server.cjs', 'lan-code.cjs', 'booth.cjs', 'highlights.cjs', 'SkyRally.html',
         '启动房主服务器.cmd', '关闭房主服务器.cmd']
output = root / 'dist' / 'SkyRally-LAN-Host-v2.0.zip'
with ZipFile(output, 'w', compression=ZIP_DEFLATED) as package:
    package.write(root / 'SkyRally-联机与观战指南.txt', '联机说明.txt')
    for name in files:
        package.write(root / 'local_host' / name, name)
with ZipFile(output) as package:
    assert package.testzip() is None
print(output)
