"""Build standalone GitHub Pages index.html from local sources; no dependencies."""
from pathlib import Path
root=Path(__file__).resolve().parent
src=root/'src'
s=(src/'index.template.html').read_text()
for key,f in [('CSS','styles.css'),('TIFF','tiff.js'),('CORE','core.js'),('RENDERER','renderer.js'),('EXPORT','export.js'),('TRACK','track.js'),('MITOSIS','mitosis.js'),('PROJECT','project.js'),('EDIT','edit.js'),('SUGGEST','suggest.js'),('LINEAGE','lineage.js'),('BLENDER','blender_animation.py'),('WORKER','worker.js'),('APP','app.js'),('EDIT_APP','edit-app.js'),('SUGGEST_APP','suggest-app.js'),('TIMELINE_CODE','timeline-app.js')]:
    s=s.replace('__'+key+'__',(src/f).read_text())
(root/'index.html').write_text(s)
print('Built',root/'index.html')
