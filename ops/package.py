"""Pack the Vite build and Lighthouse deployment manifest at the ZIP root."""
from pathlib import Path
import re
from zipfile import ZipFile, ZIP_DEFLATED

root = Path('dist')
manifest = Path('deploy.yml')
if manifest.is_symlink() or not 0 < manifest.stat().st_size <= 4096:
    raise ValueError('Invalid deploy.yml')
if root.is_symlink() or not root.is_dir():
    raise ValueError('Build dist/ first')

required = {'index.html', 'logo.svg', 'folder.svg'}
files = {}
for path in sorted(root.rglob('*')):
    name = path.relative_to(root).as_posix()
    if path.is_symlink():
        raise ValueError(f'Symlink rejected: {name}')
    if name == 'assets' and path.is_dir():
        continue
    if name not in required and not re.fullmatch(r'assets/[\w-]+\.(js|css|woff2)', name):
        raise ValueError(f'Unexpected build output: {name}')
    if not path.is_file() or not path.stat().st_size:
        raise ValueError(f'Invalid file: {name}')
    files[name] = path

if not required.issubset(files):
    raise ValueError(f'Missing files: {required.difference(files)}')
html = files['index.html'].read_text(encoding='utf-8')
for extension in ('js', 'css'):
    refs = re.findall(r'(?:src|href)="\./(assets/[^"]+\.' + extension + ')"', html)
    if not refs or not all(ref in files for ref in refs):
        raise ValueError(f'Missing {extension} entry point')

with ZipFile('site.zip', 'w', compression=ZIP_DEFLATED) as archive:
    archive.write(manifest)
    for name, path in files.items():
        archive.write(path, name)
print(f'Packaged {len(files)} static files and deploy.yml')
