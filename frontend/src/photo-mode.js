// Photo mode — pause + free camera (orbit around the drone) + screenshot.
// Builds on cine-cam infrastructure: switches to cine mode, enables OrbitControls
// to let the pilot compose the shot freely, then restores everything on exit.
//
// Usage:
//   import { enterPhotoMode, exitPhotoMode, isPhotoMode } from './photo-mode.js';
//   enterPhotoMode(renderer, loopState);
//   // later:
//   exitPhotoMode(renderer, loopState);

// DOM overlay element, created once.
let _overlay = null;
let _active = false;
let _prevCameraMode = null;
let _prevOrbitEnabled = false;
// Reference point for OrbitControls: the active drone's position at photo entry.
let _orbitTarget = null;

function getOrCreateOverlay() {
  if (_overlay) return _overlay;
  _overlay = document.createElement('div');
  _overlay.id = 'photo-mode-overlay';
  _overlay.style.cssText = [
    'position:fixed',
    'top:50%',
    'left:50%',
    'transform:translate(-50%,-50%)',
    'pointer-events:none',
    'z-index:800',
    'text-align:center',
    'font-family:monospace',
    'color:#fff',
    'text-shadow:0 0 8px #000,0 1px 3px #0008',
    'user-select:none',
  ].join(';');

  const title = document.createElement('div');
  title.textContent = 'PHOTO MODE';
  title.style.cssText = 'font-size:18px;font-weight:bold;letter-spacing:0.15em;margin-bottom:8px;color:#afe;';
  _overlay.appendChild(title);

  const hint = document.createElement('div');
  hint.textContent = 'Orbit: drag  ·  Zoom: wheel  ·  Screenshot: Comma  ·  Exit: Escape';
  hint.style.cssText = 'font-size:11px;opacity:0.75;';
  _overlay.appendChild(hint);

  document.body.appendChild(_overlay);
  _overlay.style.display = 'none';
  return _overlay;
}

// Escape listener to exit photo mode from the keyboard.
let _escListener = null;

// Enter photo mode: pause the sim, switch to cine-cam, hand control to OrbitControls.
export function enterPhotoMode(renderer, loopState) {
  if (_active) return;
  _active = true;

  // Escape key exits photo mode without going through the action loop.
  _escListener = (e) => {
    if (e.code === 'Escape') exitPhotoMode(renderer, loopState);
  };
  window.addEventListener('keydown', _escListener);

  // 1. Pause physics.
  loopState.paused = true;

  // 2. Remember where we were.
  _prevCameraMode = renderer.cameraMode;
  _prevOrbitEnabled = renderer.orbitControls.enabled;

  // 3. Switch to cine camera (positions itself on the active drone).
  if (renderer.cameraMode !== 'cine') {
    renderer.cineCam.reset();
    renderer.cameraIndex = renderer.cameraOrder.indexOf('cine');
    renderer.cameraMode = 'cine';
    renderer.activeCamera = renderer.cameras.cine;
  }

  // 4. Hand OrbitControls to the cine camera, targeting the active drone.
  const droneMesh = renderer.droneMeshes.get(renderer.activeDroneId);
  const target = droneMesh ? droneMesh.position.clone() : { x: 0, y: 0, z: 0 };
  _orbitTarget = target;

  // Re-use the existing OrbitControls instance (it was built for cameras.global).
  // Reassign it to the cine camera so the pilot can orbit freely in photo mode.
  renderer.orbitControls.object = renderer.cameras.cine;
  renderer.orbitControls.target.copy(target);
  renderer.orbitControls.enabled = true;
  renderer.orbitControls.update();

  // 5. Show overlay.
  getOrCreateOverlay().style.display = 'block';
}

// Exit photo mode: resume physics, restore camera, restore OrbitControls.
export function exitPhotoMode(renderer, loopState) {
  if (!_active) return;
  _active = false;

  // 1. Restore OrbitControls to cameras.global.
  renderer.orbitControls.object = renderer.cameras.global;
  renderer.orbitControls.enabled = _prevOrbitEnabled;

  // 2. Restore camera mode.
  if (_prevCameraMode && _prevCameraMode !== 'cine') {
    renderer.cameraIndex = renderer.cameraOrder.indexOf(_prevCameraMode);
    renderer.cameraMode = _prevCameraMode;
    renderer.activeCamera = renderer.cameras[_prevCameraMode];
    renderer.orbitControls.enabled = _prevCameraMode === 'global';
  }

  // 3. Remove Escape listener.
  if (_escListener) {
    window.removeEventListener('keydown', _escListener);
    _escListener = null;
  }

  // 4. Resume physics.
  loopState.paused = false;

  // 5. Hide overlay.
  if (_overlay) _overlay.style.display = 'none';
}

// Toggle photo mode. Returns true if now active.
export function togglePhotoMode(renderer, loopState) {
  if (_active) {
    exitPhotoMode(renderer, loopState);
    return false;
  }
  enterPhotoMode(renderer, loopState);
  return true;
}

export function isPhotoMode() {
  return _active;
}
