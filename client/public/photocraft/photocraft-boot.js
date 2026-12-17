import init, * as bindings from './photocraft-web-boot-f1b57f4718fcff8.js';
const wasm = await init({ module_or_path: './photocraft-web-boot-f1b57f4718fcff8_bg.wasm' });

window.wasmBindings = bindings;

dispatchEvent(new CustomEvent("TrunkApplicationStarted", {detail: {wasm}}));
