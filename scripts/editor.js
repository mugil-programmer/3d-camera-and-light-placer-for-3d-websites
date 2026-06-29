import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import GUI from 'lil-gui';

// ── Variables ───────────────────────────────────────────────
let scene, camera, renderer, orbit, transform;
let city, gui;
let selectedObject = null;
const spawnableObjects = new THREE.Group();
const helpers = new THREE.Group();

const clock = new THREE.Clock();
const keys = {};

// ── Initialization ───────────────────────────────────────────
function init() {
    // Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050505);
    scene.fog = new THREE.FogExp2(0x050505, 0.002);

    // Camera
    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);
    camera.position.set(100, 100, 100);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.getElementById('canvas-container').appendChild(renderer.domElement);

    // Groups
    scene.add(spawnableObjects);
    scene.add(helpers);

    // Controls
    orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.05;
    orbit.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN
    };

    transform = new TransformControls(camera, renderer.domElement);
    transform.addEventListener('dragging-changed', (event) => {
        orbit.enabled = !event.value;
    });
    scene.add(transform);

    // Lights (Default)
    const ambient = new THREE.AmbientLight(0xffffff, 0.2);
    scene.add(ambient);

    // Grid Helper
    const grid = new THREE.GridHelper(2000, 100, 0x444444, 0x222222);
    scene.add(grid);

    // Event Listeners
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('keydown', (e) => keys[e.code] = true);
    window.addEventListener('keyup', (e) => keys[e.code] = false);
    window.addEventListener('keydown', onKeyDown);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    setupGUI();
    loadCity();
    animate();
}

// ── Asset Loading ────────────────────────────────────────────
function loadCity() {
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    // Using a more reliable Draco decoder path
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    loader.setDRACOLoader(dracoLoader);

    const loaderBar = document.getElementById('loader-bar-fill');
    const loaderText = document.getElementById('loader-text');

    loader.load(
        'public/environment/environment.glb',
        (gltf) => {
            city = gltf.scene;
            
            // Optimize materials
            city.traverse((child) => {
                if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                    if (child.material) {
                        child.material.envMapIntensity = 1;
                        child.material.side = THREE.DoubleSide; // Often needed for exported environments
                    }
                }
            });

            scene.add(city);
            
            // Auto-center camera if possible
            const box = new THREE.Box3().setFromObject(city);
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            
            orbit.target.copy(center);
            camera.position.copy(center).add(new THREE.Vector3(size.x * 0.5, size.y * 0.5, size.z * 0.5));
            orbit.update();

            // Hide overlay
            const overlay = document.getElementById('loading-overlay');
            if (overlay) {
                overlay.style.opacity = '0';
                setTimeout(() => overlay.remove(), 500);
            }
        },
        (xhr) => {
            const percent = Math.round((xhr.loaded / xhr.total) * 100);
            loaderBar.style.width = percent + '%';
            loaderText.textContent = `FETCHING ASSETS... ${percent}%`;
        },
        (error) => {
            console.error('An error happened', error);
            loaderText.textContent = 'ERROR LOADING ASSETS';
            loaderText.style.color = '#ff0055';
        }
    );
}

// ── GUI Setup ────────────────────────────────────────────────
function setupGUI() {
    gui = new GUI();
    
    const sceneFolder = gui.addFolder('Scene');
    const sceneSettings = {
        fogColor: '#050505',
        fogDensity: 0.002,
        ambientIntensity: 0.2
    };
    
    sceneFolder.addColor(sceneSettings, 'fogColor').onChange(v => {
        scene.fog.color.set(v);
        scene.background.set(v);
    });
    sceneFolder.add(sceneSettings, 'fogDensity', 0, 0.01).onChange(v => scene.fog.density = v);
    
    const spawnFolder = gui.addFolder('Spawn Objects');
    spawnFolder.add({ addCamera: () => spawnCamera() }, 'addCamera').name('Add Camera');
    spawnFolder.add({ addDirectional: () => spawnLight('directional') }, 'addDirectional').name('Add Directional Light');
    spawnFolder.add({ addPoint: () => spawnLight('point') }, 'addPoint').name('Add Point Light');
    spawnFolder.add({ addSpot: () => spawnLight('spot') }, 'addSpot').name('Add Spot Light');

    const actionsFolder = gui.addFolder('Actions');
    actionsFolder.add({ export: exportScene }, 'export').name('Export Scene JSON');

    window.editorGUI = gui;
}

// ── Spawning Logic ───────────────────────────────────────────
function spawnCamera() {
    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    cam.position.copy(camera.position);
    cam.rotation.copy(camera.rotation);
    cam.userData.type = 'Camera';
    cam.name = `Camera_${spawnableObjects.children.length}`;
    
    const helper = new THREE.CameraHelper(cam);
    helpers.add(helper);
    cam.userData.helper = helper;

    spawnableObjects.add(cam);
    selectObject(cam);
}

function spawnLight(type) {
    let light;
    let helper;

    switch(type) {
        case 'directional':
            light = new THREE.DirectionalLight(0xffffff, 1);
            helper = new THREE.DirectionalLightHelper(light, 10);
            break;
        case 'point':
            light = new THREE.PointLight(0xffffff, 1, 100);
            helper = new THREE.PointLightHelper(light, 5);
            break;
        case 'spot':
            light = new THREE.SpotLight(0xffffff, 1, 100, Math.PI / 6);
            helper = new THREE.SpotLightHelper(light);
            break;
    }

    light.position.copy(camera.position).add(new THREE.Vector3(0, 0, -20).applyQuaternion(camera.quaternion));
    light.castShadow = true;
    light.userData.type = 'Light';
    light.userData.lightType = type;
    light.name = `${type.charAt(0).toUpperCase() + type.slice(1)}Light_${spawnableObjects.children.length}`;

    helpers.add(helper);
    light.userData.helper = helper;

    spawnableObjects.add(light);
    selectObject(light);
}

// ── Selection & Manipulation ─────────────────────────────────
function selectObject(obj) {
    if (selectedObject === obj) return;
    
    selectedObject = obj;
    transform.attach(obj);
    
    // Update Property GUI
    updateObjectGUI();
}

let objectFolder = null;
function updateObjectGUI() {
    if (objectFolder) objectFolder.destroy();
    if (!selectedObject) return;

    objectFolder = gui.addFolder(`Edit: ${selectedObject.name}`);
    
    const params = {
        name: selectedObject.name,
        visible: selectedObject.visible
    };

    objectFolder.add(params, 'name').onChange(v => selectedObject.name = v);
    objectFolder.add(params, 'visible').onChange(v => {
        selectedObject.visible = v;
        if (selectedObject.userData.helper) selectedObject.userData.helper.visible = v;
    });

    if (selectedObject.userData.type === 'Light') {
        objectFolder.addColor(selectedObject, 'color');
        objectFolder.add(selectedObject, 'intensity', 0, 10);
        if (selectedObject.distance !== undefined) objectFolder.add(selectedObject, 'distance', 0, 1000);
        if (selectedObject.angle !== undefined) objectFolder.add(selectedObject, 'angle', 0, Math.PI / 2);
    }

    if (selectedObject.userData.type === 'Camera') {
        objectFolder.add(selectedObject, 'fov', 1, 120).onChange(() => selectedObject.updateProjectionMatrix());
    }

    objectFolder.add({ delete: () => deleteSelected() }, 'delete').name('Delete Object');
}

function deleteSelected() {
    if (!selectedObject) return;
    
    const obj = selectedObject;
    transform.detach();
    selectedObject = null;
    
    if (obj.userData.helper) {
        helpers.remove(obj.userData.helper);
        obj.userData.helper.dispose();
    }
    
    spawnableObjects.remove(obj);
    if (objectFolder) objectFolder.destroy();
}

// ── Event Handlers ───────────────────────────────────────────
function onPointerDown(event) {
    // If clicking on UI, ignore
    if (event.target !== renderer.domElement) return;

    const mouse = new THREE.Vector2();
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouse, camera);

    // Only select if we are NOT clicking on a gizmo
    if (transform.dragging) return;
    
    // Check if we hit a gizmo part (hacky way to check if TransformControls is active)
    const gizmoHits = raycaster.intersectObjects(transform.children, true);
    if (gizmoHits.length > 0) return;

    const intersects = raycaster.intersectObjects(spawnableObjects.children, true);

    if (intersects.length > 0) {
        let clicked = intersects[0].object;
        while(clicked.parent && clicked.parent !== spawnableObjects) {
            clicked = clicked.parent;
        }
        selectObject(clicked);
        // Disable rotation for this click if we just selected something
        orbit.enabled = false;
        setTimeout(() => orbit.enabled = true, 100);
    } else {
        // If clicked empty space, optionally deselect (user preference)
        // For now, let's keep it selected to allow rotation around it
    }
}

function onKeyDown(event) {
    switch (event.code) {
        case 'KeyQ': transform.setMode('translate'); break;
        case 'KeyW': transform.setMode('translate'); break;
        case 'KeyE': transform.setMode('rotate'); break;
        case 'KeyR': transform.setMode('scale'); break;
        case 'Delete': deleteSelected(); break;
        case 'Backspace': deleteSelected(); break;
    }
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// ── Movement Logic ───────────────────────────────────────────
function updateMovement(delta) {
    const speed = 100 * delta;
    const direction = new THREE.Vector3();
    
    if (keys['KeyW']) direction.z -= 1;
    if (keys['KeyS']) direction.z += 1;
    if (keys['KeyA']) direction.x -= 1;
    if (keys['KeyD']) direction.x += 1;
    if (keys['Space']) direction.y += 1;
    if (keys['ControlLeft']) direction.y -= 1;

    if (direction.length() > 0) {
        direction.normalize().multiplyScalar(speed);
        direction.applyQuaternion(camera.quaternion);
        camera.position.add(direction);
        orbit.target.add(direction);
    }
}

// ── Export Logic ─────────────────────────────────────────────
function exportScene() {
    const data = {
        metadata: {
            generator: 'City Editor',
            version: '1.0',
            exportedAt: new Date().toISOString()
        },
        scene: {
            fog: {
                color: scene.fog.color.getHex(),
                density: scene.fog.density
            }
        },
        objects: spawnableObjects.children.map(obj => {
            const entry = {
                name: obj.name,
                type: obj.userData.type,
                position: obj.position.toArray(),
                rotation: obj.rotation.toArray(),
                scale: obj.scale.toArray()
            };

            if (obj.userData.type === 'Light') {
                entry.lightType = obj.userData.lightType;
                entry.color = obj.color.getHex();
                entry.intensity = obj.intensity;
                if (obj.distance) entry.distance = obj.distance;
                if (obj.angle) entry.angle = obj.angle;
            }

            if (obj.userData.type === 'Camera') {
                entry.fov = obj.fov;
                entry.aspect = obj.aspect;
            }

            return entry;
        })
    };

    const blob = new Blob([JSON.stringify(data, null, 4)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'city_scene_config.json';
    link.click();
}

// ── Animation Loop ───────────────────────────────────────────
function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();

    updateMovement(delta);
    orbit.update();
    
    // Update helpers
    helpers.children.forEach(h => {
        if (h.update) h.update();
    });

    renderer.render(scene, camera);
}

init();
