/**
 * Curated director's recipes for stable-diffusion.cpp's sd-server.
 *
 * Defaults and constraints mirror examples/server/recipes/*.json and the model
 * guides in docs/models/. Community model/quant links and hardware notes are
 * sourced from awesome-minimax-H3 and minimax-h3-16gb.
 */

export const SOURCES = [
  {
    title: 'Awesome MiniMax-H3',
    url: 'https://github.com/wildminder/awesome-minimax-H3',
    note: 'Checkpoints, GGUF quants, text encoders, Turbo LoRAs and performance guides',
  },
  {
    title: 'MiniMax H3 on 16 GB / 8 GB',
    url: 'https://github.com/Tomiigo/minimax-h3-16gb',
    note: 'Measured VRAM/RAM ceilings, six-section prompt format and --fast-disk finding',
  },
  {
    title: 'sd.cpp · MiniMax-H3 guide',
    url: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3.md',
    note: 'Component slots, FL2VA / Ref2VA usage and attention-chunk tuning',
  },
  {
    title: 'sd.cpp · LLaDA-Image editing',
    url: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/llada_image.md#image-editing',
    note: 'SigVQ connectors, reference-image editing and 4-step Turbo settings',
  },
];

export const HARDWARE_PROFILES = [
  {
    id: 'h3-16gb',
    title: 'MiniMax-H3 · 16 GB NVIDIA (e.g. RTX 5070 Ti)',
    vram: '16 GB VRAM · 32 GB+ RAM',
    flags: ['--offload-to-cpu', '--max-vram 12', '--model-args minimax_h3_attn_chunk_budget=0.25'],
    notes: [
      'Use pruned INT8-ConvRot or FP8-Scaled FL2VA/Ref2VA weights (~19.5 GB) plus the matching Qwen3-VL-32B MiniMax-H3 encoder.',
      'Turbo 4/8-step acceleration LoRAs cut sampling time sharply; load them through the structured `lora` array.',
      'Keep weights on a fast disk; the 8 GB reference workflow re-reads offloaded weights every step.',
    ],
    source: SOURCES[1].url,
  },
  {
    id: 'h3-8gb',
    title: 'MiniMax-H3 · 8–12 GB NVIDIA',
    vram: '8–12 GB VRAM · 32 GB RAM',
    flags: ['--offload-to-cpu', '--max-vram 6', '--model-args minimax_h3_attn_chunk_budget=0.25', '--fast-disk'],
    notes: [
      'System RAM is often the real wall (16 GB host RAM stalls); prefer >=32 GB host RAM.',
      'Lower resolution (768×432 or 832×480), shorter clips (5–22 frames on the 17k+5 grid), and Turbo LoRAs.',
      'Flash attention is needed for long-reference LLaDA-Image edits on 12 GB.',
    ],
    source: SOURCES[0].url,
  },
  {
    id: 'llada-12gb',
    title: 'LLaDA-Image · 6–12 GB with segmented execution',
    vram: '6 GB+ VRAM works via CPU offload',
    flags: ['--offload-to-cpu', '--max-vram 6'],
    notes: [
      'Weights total ~16 GB, but segmented execution streams them; --max-vram 3 still yields byte-identical output at ~2.5× time (512×512).',
      'Turbo: 4 steps, CFG 1.0. Base: 50 steps, CFG 5.',
      'Editing needs connectors containing SigVQ; base-model editing should stay at 1024×1024.',
    ],
    source: SOURCES[3].url,
  },
];

const H3_SLOTS = [
  { id: 'diffusion_model', required: true, label: 'Diffusion transformer', folder: 'diffusion_models/', hint: 'FL2VA or Ref2VA; pruned FP8/INT8 ~19.5 GB, GGUF quants available', url: 'https://github.com/wildminder/awesome-minimax-H3#gguf' },
  { id: 'llm', required: true, label: 'Text encoder', folder: 'text_encoders/', hint: 'MiniMax-H3 Qwen3-VL-32B, or P-H3-Image 4B (bundled connector)', url: 'https://github.com/wildminder/awesome-minimax-H3#text-encoder' },
  { id: 'llm_vision', required: false, label: 'Vision tower', folder: 'text_encoders/', hint: 'Required for reference images/videos if not bundled in the 32B encoder', url: 'https://github.com/wildminder/awesome-minimax-H3#text-encoder' },
  { id: 'vae', required: false, label: 'Video VAE', folder: 'vae/', hint: 'minimax_h3_video_vae_fp16 (~5.2 GB)', url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae' },
  { id: 'tae', required: false, label: 'Tiny autoencoder (TAE)', folder: 'vae/', hint: 'Alternative to full video VAE for quick previews', url: 'https://github.com/wildminder/awesome-minimax-H3#tae' },
  { id: 'audio_vae', required: false, label: 'Audio VAE', folder: 'vae/', hint: 'minimax_h3_audio_vae_fp32 (~0.6 GB); omit for silent video', url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae' },
];

const LLADA_SLOTS = [
  { id: 'diffusion_model', required: true, label: 'Transformer', folder: 'diffusion_models/', hint: 'llada-image-turbo-f16.gguf (Turbo) or llada-image-f16.gguf (Base)', url: 'https://huggingface.co/fszontagh/LLaDA-Image-Turbo-GGUF' },
  { id: 'llm', required: true, label: 'Text encoder', folder: 'text_encoders/', hint: 'Must match Base or Turbo variant — never mix', url: 'https://huggingface.co/fszontagh/LLaDA-Image-Turbo-GGUF' },
  { id: 'tokenizer', required: true, label: 'LLaDA2 tokenizer.json', folder: 'tokenizers/', hint: 'Shared by Base and Turbo', url: 'https://huggingface.co/inclusionAI/LLaDA-Image-Turbo' },
  { id: 'embeddings_connectors', required: true, label: 'Connectors (edit needs SigVQ)', folder: 'text_encoders/', hint: 'Use *-connectors-edit.safetensors for instruction-guided editing', url: 'https://huggingface.co/fszontagh/LLaDA-Image-Turbo-GGUF' },
  { id: 'vae', required: false, label: 'FLUX.2 VAE (or TAE)', folder: 'vae/', hint: 'llada_vae.safetensors; shared by Base and Turbo', url: 'https://huggingface.co/inclusionAI/LLaDA-Image-Turbo' },
];

const H3_SIX_SECTION = `subject_definitions:   <Subject 1> = ...
summary:               [video editing] The target video is an edited version of <Picture 1>...
retention_analysis:    <Picture 1> = keep camera work, change setting and lighting
detailed_description:  Wide shot, slow dolly through ... natural motion, 24 fps
overall_soundscape:    rain on pavement, distant traffic, soft footsteps
non_diegetic_music:    subtle warm analog synth pad`;

export const RECIPES = [
  {
    id: 'minimax-h3-fl2va',
    name: 'MiniMax H3 · FL2VA',
    family: 'MiniMax-H3',
    category: 'motion',
    kind: 'vid_gen',
    defaultMode: 'video',
    summary: 'Text-, first-frame- or first/last-frame-to-video with native stereo audio. 24 fps, 17k+5 frame grid.',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3.md',
    defaults: { width: 1344, height: 768, steps: 20, cfg: 1, sampler: 'euler', scheduler: 'discrete', videoFrames: 56, fps: 24, flowShift: 12 },
    constraints: { sizeMultiple: 32, frameStep: 17, frameOffset: 5, minFrames: 5, fixedFps: 24 },
    inputs: { firstFrame: true, endFrame: true, refImages: false, maxRefImages: 0 },
    components: H3_SLOTS,
    promptGuide: {
      title: 'H3 video prompt',
      text: 'Describe subject, camera movement, lighting and soundscape. Audio VAE is optional (omit for silent video).',
      template: 'A cinematic wide shot of..., slow dolly-in, volumetric light, 24 fps. Ambient sound: ...; soft score: ...',
    },
    notes: ['Frames align to 17k+5 (5, 22, 39, 56, 73, ...).', 'Width and height align upward to a multiple of 32.', '24 fps is fixed by the model.'],
  },
  {
    id: 'minimax-h3-ref2va',
    name: 'MiniMax H3 · Ref2VA',
    family: 'MiniMax-H3',
    category: 'motion',
    kind: 'vid_gen',
    defaultMode: 'video',
    summary: 'Omni-reference video + audio conditioning from images, video or audio references using <Picture 1> tokens.',
    docsUrl: 'https://github.com/Tomiigo/minimax-h3-16gb',
    defaults: { width: 1344, height: 768, steps: 20, cfg: 1, sampler: 'euler', scheduler: 'discrete', videoFrames: 56, fps: 24, flowShift: 12 },
    constraints: { sizeMultiple: 32, frameStep: 17, frameOffset: 5, minFrames: 5, fixedFps: 24 },
    inputs: { firstFrame: false, endFrame: false, refImages: true, maxRefImages: 9, refToken: '<Picture 1>' },
    components: H3_SLOTS,
    promptGuide: {
      title: 'Six-section reference prompt',
      text: 'Reference path uses the six-section MiniMax format in order. Name every <Picture N> in subject_definitions.',
      template: H3_SIX_SECTION,
    },
    notes: ['Requires Ref2VA transformer and the matching Qwen3-VL vision tower.', 'Reference images cannot be combined with init_image/end_image.', 'Six-section prompt format is documented in Tomiigo/minimax-h3-16gb.'],
  },
  {
    id: 'minimax-h3-image',
    name: 'MiniMax H3 · Image',
    family: 'MiniMax-H3',
    category: 'edit',
    kind: 'img_gen',
    defaultMode: 'edit',
    summary: '6-step H3-Image still generation and reference-image editing with the 2D image VAE.',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3_image.md',
    defaults: { width: 1024, height: 1024, steps: 6, cfg: 1, sampler: 'euler', scheduler: 'discrete', customSigmas: [1.0, 0.9675236940383911, 0.8875485062599182, 0.75, 0.5327739119529724, 0.23200887441635132, 0.0] },
    constraints: { sizeMultiple: 32, editSizeMultiple: 32 },
    inputs: { firstFrame: false, endFrame: false, refImages: true, maxRefImages: 4, refToken: '<Picture 1>' },
    components: [
      { id: 'diffusion_model', required: true, label: 'H3-Image transformer', folder: 'diffusion_models/', hint: 'MiniMax-H3-Image six-step PDD checkpoint', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3-Image' },
      { id: 'llm', required: true, label: 'Text encoder', folder: 'text_encoders/', hint: 'Qwen3-VL-32B MiniMax-H3 or P-H3-Image 4B', url: 'https://github.com/wildminder/awesome-minimax-H3#text-encoder' },
      { id: 'llm_vision', required: false, label: 'Vision tower', folder: 'text_encoders/', hint: 'Required for reference-image editing', url: 'https://github.com/wildminder/awesome-minimax-H3#text-encoder' },
      { id: 'vae', required: true, label: 'MiniMax-H3-Image 2D VAE', folder: 'vae/', hint: 'Not the video VAE', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3-Image' },
    ],
    promptGuide: {
      title: 'Edit instruction',
      text: 'Describe the desired change to the reference image; keep the reference prompt token when using <Picture 1>.',
      template: 'Change the lighting in <Picture 1> to golden hour while keeping the subject and camera angle unchanged.',
    },
    notes: ['Uses a 6-step custom sigma schedule.', 'Editing sends images through ref_images, not init_image.'],
  },
  {
    id: 'llada-image-turbo',
    name: 'LLaDA-Image Turbo · 4-step',
    family: 'LLaDA-Image',
    category: 'edit',
    kind: 'img_gen',
    defaultMode: 'edit',
    summary: 'Fast 6B text-to-image and plain-language instruction editing; 4 steps, CFG 1.0, SigVQ edit connectors.',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/llada_image.md#image-editing',
    defaults: { width: 1024, height: 1024, steps: 4, cfg: 1, sampler: 'euler', scheduler: 'llada_image' },
    constraints: { sizeMultiple: 16, editSizeMultiple: 32 },
    inputs: { firstFrame: false, endFrame: false, refImages: true, maxRefImages: 1 },
    components: LLADA_SLOTS,
    promptGuide: {
      title: 'Plain edit instruction',
      text: 'No prompt templating needed. Describe the edit as a plain sentence; pass the source image as a reference.',
      template: "change the sign text to 'sd.cpp'",
    },
    notes: [
      'CFG 1.0 and 4 steps only — guidance is distilled away; higher CFG degrades output and doubles text-encoder cost.',
      'Editing requires *-connectors-edit.safetensors (includes the 2.6 GB SigVQ encoder).',
      'Editing needs width/height divisible by 32; output dimensions are rounded up to a multiple of 16.',
    ],
  },
  {
    id: 'llada-image',
    name: 'LLaDA-Image Base · 50-step',
    family: 'LLaDA-Image',
    category: 'edit',
    kind: 'img_gen',
    defaultMode: 'edit',
    summary: 'Quality-focused 6B text-to-image and editing checkpoint; 50 steps, CFG 5, base connectors must not be mixed with Turbo.',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/llada_image.md#image-editing',
    defaults: { width: 1024, height: 1024, steps: 50, cfg: 5, sampler: 'euler', scheduler: 'llada_image' },
    constraints: { sizeMultiple: 16, editSizeMultiple: 32 },
    inputs: { firstFrame: false, endFrame: false, refImages: true, maxRefImages: 1 },
    components: LLADA_SLOTS.map(s => s.id === 'embeddings_connectors'
      ? { ...s, hint: 'Use llada-image-connectors-edit.safetensors for editing (SigVQ); base components are not interchangeable with Turbo' }
      : s),
    promptGuide: {
      title: 'Plain edit instruction',
      text: 'Describe the edit plainly. Base-model editing should stay at 1024×1024; 512×512 leaves the reference almost unchanged.',
      template: 'Change the sky to a stormy sunset and add soft rim lighting on the subject.',
    },
    notes: ['Edit at 1024×1024 (divisible by 32).', 'Editing runs reference + target in one sequence (~2× tokens); flash attention needed on 12 GB.', 'Do not mix Base and Turbo transformer, text encoder or connectors.'],
  },
  {
    id: 'hyperflow-h3-flash-fl2va',
    name: 'HyperFlow H3 Flash · FL2VA',
    family: 'MiniMax-H3',
    category: 'motion',
    kind: 'vid_gen',
    defaultMode: 'video',
    summary: '6-step HyperFlow schedule with H3 FL2VA components (124 frames, custom sigmas, flow shift 12).',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/examples/server/recipes/hyperflow-h3-flash-fl2va.json',
    defaults: { width: 1344, height: 768, steps: 6, cfg: 1, sampler: 'euler', scheduler: 'discrete', videoFrames: 124, fps: 24, flowShift: 12, customSigmas: [1.0, 0.982655942, 0.914642572, 0.674755692, 0.385223746, 0.159055337, 0.0] },
    constraints: { sizeMultiple: 32, frameStep: 17, frameOffset: 5, minFrames: 5, fixedFps: 24 },
    inputs: { firstFrame: true, endFrame: true, refImages: false, maxRefImages: 0 },
    components: H3_SLOTS.map(s => s.id === 'diffusion_model'
      ? { ...s, label: 'HyperFlow H3 Flash FL2VA transformer', url: 'https://huggingface.co/VideoRebirthAI/hyperflow-h3-flash' }
      : s),
    promptGuide: {
      title: 'H3 video prompt',
      text: 'Describe subject, camera movement and soundscape; 6-step HyperFlow sampling.',
      template: 'A tracking shot through..., warm backlight, 24 fps. Ambient sound: ...',
    },
    notes: ['Uses the HyperFlow 6-step sigma schedule.', 'Reuses MiniMax-H3 encoders and VAEs.'],
  },
  {
    id: 'default',
    name: 'Engine default',
    family: 'Generic',
    category: 'still',
    kind: 'img_gen',
    defaultMode: 'image',
    summary: 'Use settings configured on sd-server (checkpoint / recipe loaded at startup).',
    docsUrl: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/examples/server/README.md',
    defaults: {},
    constraints: {},
    inputs: { firstFrame: true, endFrame: false, refImages: true, maxRefImages: 4 },
    components: [],
    promptGuide: { title: 'Prompt', text: 'Use the parameters configured on sd-server.', template: '' },
    notes: [],
  },
];

export function listRecipes() {
  return RECIPES;
}

export function recipeById(id) {
  return RECIPES.find(r => r.id === id) || null;
}

/** Ceiling-align a positive integer to a multiple of `multiple`. */
export function alignMultiple(value, multiple) {
  if (!multiple || multiple <= 1) return Math.max(1, Math.round(Number(value) || 1));
  const n = Math.max(1, Math.round(Number(value) || 1));
  return Math.ceil(n / multiple) * multiple;
}

/** MiniMax-H3 frame grid: 17k + 5, minimum 5. */
export function alignH3Frames(value, { step = 17, offset = 5, minFrames = 5 } = {}) {
  const n = Math.max(minFrames, Math.round(Number(value) || minFrames));
  const k = Math.max(0, Math.ceil((n - offset) / step));
  return Math.max(minFrames, offset + k * step);
}

/**
 * Normalise a studio generation spec against a recipe's constraints.
 * User-provided steps/cfg/sampler stay authoritative; structural constraints
 * (dimensions, frame grid, fps, sigma schedule) are enforced here.
 */
export function applyRecipe(spec) {
  const out = { ...spec };
  const recipe = recipeById(spec.recipe);
  out.kind = recipe?.kind || (spec.mode === 'video' ? 'vid_gen' : 'img_gen');
  if (!recipe) return out;

  const c = recipe.constraints || {};
  const d = recipe.defaults || {};
  const isEdit = spec.mode === 'edit';
  const multiple = isEdit && c.editSizeMultiple ? c.editSizeMultiple : c.sizeMultiple;
  out.width = alignMultiple(out.width ?? d.width ?? 1024, multiple);
  out.height = alignMultiple(out.height ?? d.height ?? 1024, multiple);
  out.steps = Number(out.steps ?? d.steps ?? 20);
  out.cfg = Number(out.cfg ?? d.cfg ?? 7);
  out.sampler = out.sampler || d.sampler;
  out.scheduler = out.scheduler || d.scheduler;
  if (d.flowShift != null && out.flowShift == null) out.flowShift = d.flowShift;
  if (d.customSigmas && out.customSigmas == null) out.customSigmas = d.customSigmas;

  if (out.kind === 'vid_gen') {
    const frames = Number(out.videoFrames ?? d.videoFrames ?? 56);
    out.videoFrames = c.frameStep ? alignH3Frames(frames, c) : Math.max(1, Math.round(frames));
    out.fps = c.fixedFps || Number(out.fps ?? d.fps ?? 24);
  }
  return out;
}
