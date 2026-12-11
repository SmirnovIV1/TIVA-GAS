import sys, pathlib
root = pathlib.Path(sys.argv[1])
src, dist = root / 'src', root / 'dist'
eng = (src / 'engine.js').read_text(encoding='utf-8').replace('/*FIXED_MODELS*/[]', (src / 'fixed_models.json').read_text(encoding='utf-8'))
(root / 'build').mkdir(exist_ok=True)
(root / 'build' / 'engine.js').write_text(eng, encoding='utf-8')
if (src / 'index.html').exists():
    html = (src / 'index.html').read_text(encoding='utf-8')
    html = html.replace('/*CSS*/', (src / 'style.css').read_text(encoding='utf-8'))
    html = html.replace('/*ENGINE*/', eng).replace('/*UI*/', (src / 'ui.js').read_text(encoding='utf-8'))
    dist.mkdir(exist_ok=True)
    (dist / 'index.html').write_text(html, encoding='utf-8')
    print('built', len(html))
