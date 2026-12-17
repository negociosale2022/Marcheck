# Genera dist/MARCHECK.html: la aplicación completa en un solo archivo, que pide TODOS los datos al servidor de MARCHECK
# publicado (nunca a los proveedores directamente). Uso:
#   python3 standalone/build.py https://tu-web.onrender.com
# (o la variable MARCHECK_SERVER). Sin dirección, usa https://marcheck.onrender.com.
import os, re, sys, json, base64, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
pub = R / 'public'
server = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get('MARCHECK_SERVER', 'https://marcheck.onrender.com')).rstrip('/')
if not re.match(r'^https?://[\w.-]+(:\d+)?$', server): sys.exit('Dirección del servidor no válida: ' + server)
html = (pub / 'index.html').read_text()
css = (pub / 'styles.css').read_text()
app = (pub / 'app.js').read_text()

def module_iife(path):
    src = path.read_text()
    names = re.findall(r'^export (?:async )?(?:function|const|let) (\w+)', src, flags=re.M)
    body = re.sub(r"^import \{[^}]+\} from '\./[\w-]+\.js';\n", '', src, flags=re.M)  # los módulos ya están definidos antes
    body = re.sub(r'^export ', '', body, flags=re.M)
    return f"const {{ {', '.join(names)} }} = (() => {{\n{body}\nreturn {{ {', '.join(names)} }};\n}})();\n"

app = re.sub(r"^import \{[^}]+\} from '\./[\w-]+\.js';\n", '', app, flags=re.M)
mod = module_iife(pub / 'search.js') + module_iife(pub / 'datacore.js') + module_iife(pub / 'assess.js') + module_iife(pub / 'fishing.js') + app

# Sin instalación como aplicación (se abre como file://): se quitan manifiesto, iconos externos y etiquetas SEO
html = re.sub(r'<!--pwa-->.*?<!--/pwa-->', '<link rel="icon" href="data:image/png;base64,' + base64.b64encode((pub / 'icons' / 'favicon-32.png').read_bytes()).decode() + '">', html, flags=re.S)
html = re.sub(r'<!--seo-->.*?<!--/seo-->', '', html, flags=re.S)
html = html.replace('<link rel="stylesheet" href="/styles.css">', f'<style>\n{css}\n</style>')
html = html.replace('<script type="module" src="/app.js"></script>',
    f'<script>window.MARCHECK_SERVER = {json.dumps(server)};</script>\n<script type="module">\n{mod}\n</script>')
out = R / 'dist' / 'MARCHECK.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html)
print(out, len(html) // 1024, 'KB · datos de', server)
