# HOLYai0wood · PEGAR Y EJECUTAR EN COLAB T4 ($0) · v4.0
# Ultra gore a TODO COLOR · binario CUDA12 precompilado · 4 componentes MiniMax-H3 · sin compilar
import glob, json, os, shutil, subprocess, sys, time, zipfile
from pathlib import Path
def sh(c):
    print("$", " ".join(map(str, c)), flush=True)
    return subprocess.run(list(map(str, c)), text=True, capture_output=True)
print("HOLYai0wood CELDA v4.0 · binario CUDA12 precompilado · ultra gore color", flush=True)
r_gpu = sh(['nvidia-smi','--query-gpu=name,memory.total','--format=csv,noheader,nounits'])
if r_gpu.returncode != 0 or not r_gpu.stdout.strip():
    raise RuntimeError("SIN GPU EN ESTA SESION DE COLAB: Entorno -> Cambiar tipo de entorno -> "
                       "Acelerador T4 GPU -> Guardar (reinicia el entorno) -> volver a ejecutar esta celda.")
print("GPU detectada:", r_gpu.stdout.strip(), flush=True)
W = Path('/content'); R = W / 'HOLYai0wood'
if not (R / 'python/pipeline.py').exists():
    assert not sh(['git','clone','--branch','arena/d26a3883-holyai0wood','--single-branch',
                   'https://github.com/MOVIECR/HOLYai0wood.git',str(R)]).returncode
os.chdir(R); sys.path.insert(0, str(R))
from python import pipeline as pl
vram = int(r_gpu.stdout.strip().splitlines()[0].rsplit(',',1)[-1])
assert vram >= 8000, f'VRAM {vram} MB insuficiente'
c = pl.local_screenplay({
  'title':'Romero en ruinas','num_scenes':6,'clip_seconds':10,'language':'es','tone':'tenso',
  'genre':'zombis ultra gore a todo color, sangre arterial, desgarros y vísceras, sin blanco y negro, 35mm, estilo Romero y Tarantino',
  'continuity':'Elena_abrigo_gris_y_Clara_vestido_rojo','lighting':'nocturna_fria_con_contraluz_rojo_y_amber',
  'dialogue':['¿Quién queda ahí fuera?','Cierra la puerta. No mires atrás.','¡No es humana!','¡Atrás! ¡Atrás!','Cuenta los cartuchos.','Seguimos aquí.'],
  'perfil':'local_low_vram','modelo':'unsloth/MiniMax-H3-GGUF:Q2_K'})
g, a = pl.validate_guion(c); assert g is not None, a['errors']
m = a['metrics']
print(f"PLANOS=6 FRAMES={m['total_frames']} | estimado VRAM/RAM={m['vram_peak_mb']}/{m['ram_peak_mb']} MB | {m['ms_per_frame']} ms/frame | {m['estado']}", flush=True)
Path('guion_produccion.json').write_text(json.dumps(c, ensure_ascii=False, indent=2), encoding='utf-8')
from huggingface_hub import hf_hub_download
REPO = 'unsloth/MiniMax-H3-GGUF'
f = glob.glob('/root/.cache/huggingface/hub/models--unsloth--MiniMax-H3-GGUF/snapshots/*/minimax_h3_fl2va_pruned-Q2_K.gguf')
weights = Path(f[0]) if f else Path(hf_hub_download(REPO, 'minimax_h3_fl2va_pruned-Q2_K.gguf'))
# MiniMax-H3 en sd.cpp requiere 4 componentes (difusor, LLM/Qwen3-VL, VAE video, VAE audio).
llm  = Path(hf_hub_download(REPO, 'qwen3vl_32b_minimax_h3-Q2_K_M.gguf'))
vae  = Path(hf_hub_download(REPO, 'vae/minimax_h3_video_vae_fp16.safetensors'))
avae = Path(hf_hub_download(REPO, 'vae/minimax_h3_audio_vae_fp32.safetensors'))
print('pesos:', weights.name, llm.name, vae.name, avae.name, flush=True)

# 1) Reutilizar binario compilado, 2) binario oficial CUDA12 precompilado (~1,2 GB, ~20 s), 3) compilar.
srv_bin = W / 'sdcpp/build/bin/sd-server'
if srv_bin.is_file():
    print('build sd.cpp rc: 0 (binario ya compilado, reutilizando)', flush=True)
else:
    REL = 'master-1339-75c49f8'
    URL = (f'https://github.com/leejet/stable-diffusion.cpp/releases/download/{REL}/'
           f'sd-{REL}-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip')
    z = W / 'sdcpp_cuda12.zip'; out = W / 'sdcpp_prebuilt'
    print('descargando sd-server CUDA12 precompilado (sin compilar)...', flush=True)
    r = sh(['curl','-fL','--retry','2','-o',str(z),URL])
    print('descarga binario rc:', r.returncode, flush=True)
    if r.returncode == 0 and z.stat().st_size > 100_000_000:
        out.mkdir(exist_ok=True)
        with zipfile.ZipFile(z) as zf: zf.extractall(out)
        found_bin = glob.glob(str(out / '**' / 'sd-server'), recursive=True)
        if found_bin:
            srv_bin = Path(found_bin[0]); os.chmod(srv_bin, 0o755)
            libs = {str(p.parent) for p in out.rglob('libcudart.so*')}
            if libs:
                os.environ['LD_LIBRARY_PATH'] = ':'.join(sorted(libs) + [os.environ.get('LD_LIBRARY_PATH','')])
            print('sd-server precompilado:', srv_bin, '| libcudart:', bool(libs), flush=True)
    if not srv_bin.is_file():
        b = W / 'sdcpp'
        if not (b / 'CMakeLists.txt').is_file():
            shutil.rmtree(b, ignore_errors=True)
            assert not sh(['git','clone','--depth','1','https://github.com/leejet/stable-diffusion.cpp.git',str(b)]).returncode
        if not (b / 'ggml' / 'CMakeLists.txt').is_file():
            print('inicializando submodule ggml...', flush=True)
            assert not sh(['git','-C',str(b),'submodule','update','--init','--recursive','--depth','1','ggml']).returncode
        os.environ['PATH'] = '/usr/local/cuda/bin:' + os.environ.get('PATH','')
        jobs = max(1, min(2, os.cpu_count() or 2))
        flags = ('-DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON -DSD_SERVER_BUILD_FRONTEND=OFF '
                 '-DSD_CUDA_CUTLASS_PATH= -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPUS=OFF')
        build_sh = (f'set -o pipefail; cmake -S {b} -B {b}/build {flags} '
                    f'&& cmake --build {b}/build -j{jobs} 2>&1 | tee {W}/build.log '
                    f'| grep --line-buffered -E "^\\[ *[0-9]+%\\]|error:|Error|fatal error|Built target"')
        r = subprocess.run(['bash','-lc',build_sh], text=True)
        print('build sd.cpp rc:', r.returncode, flush=True)
        assert r.returncode == 0
        srv_bin = b / 'build/bin/sd-server'
assert srv_bin.is_file(), f'no apareció {srv_bin}'

# --params-backend disk: 25,6 GB de pesos con 12,7 GB de RAM; T4 15 GB para compute.
srv = subprocess.Popen([str(srv_bin),
    '--diffusion-model',str(weights),'--llm',str(llm),'--vae',str(vae),'--audio-vae',str(avae),
    '--listen-ip','127.0.0.1','--listen-port','8368',
    '--backend','cuda0','--params-backend','disk','--max-vram','-1',
    '--sampling-method','euler','--cfg-scale','1'],
    stdout=(W/'sd_server.log').open('w'), stderr=subprocess.STDOUT)
ok = False
for _ in range(90):
    time.sleep(1)
    if srv.poll() is not None: break
    if sh(['curl','-s','-m','1','http://127.0.0.1:8368/sdcpp/v1/capabilities']).stdout:
        ok = True
        break
print('sd-server listo:', ok, '| pid:', srv.pid, '| rc:', srv.poll(), flush=True)
if not ok:
    print('== sd_server.log (tail) ==', flush=True)
    print((W/'sd_server.log').read_text(errors='replace')[-2500:], flush=True)
assert ok, 'revisa /content/sd_server.log'
r = sh([sys.executable,'python/pipeline.py','--contract','guion_produccion.json','--out','guion_produccion.json',
        '--render','--engine-url','http://127.0.0.1:8368','--width','768','--height','448','--measure'])
print((r.stdout or '')[-2500:], flush=True)
if r.returncode: print('stderr:', (r.stderr or '')[-1200:], flush=True)
t = Path('guion_produccion.telemetria.jsonl')
print('== CALIBRACION_JSONL ==', flush=True)
print(t.read_text(encoding='utf-8') if t.exists() else 'SIN TELEMETRIA REAL', flush=True)
