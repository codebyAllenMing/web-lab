// Renderer, camera, light and the render loop. The tree (seed) and the look (season still) can be changed without
// rebuilding the rest.

import {
	ACESFilmicToneMapping,
	Color,
	DirectionalLight,
	Fog,
	Group,
	HemisphereLight,
	InstancedBufferAttribute,
	InstancedMesh,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	MeshStandardMaterial,
	PCFSoftShadowMap,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createGround, createSky } from "@/scene/landscape";
import {
	createLeafDepthMaterial,
	createLeafGeometry,
	createLeafMaterial,
	createLeafTexture,
	setLeafLight,
} from "@/scene/leaf-material";
import { computeLeafLight, placeLeaves, type LeafSet } from "@/scene/leaves";
import { looks, type Look, type LookName } from "@/scene/looks";
import { growTree, type Tree } from "@/scene/tree";
import { buildTubes, buildTwigs } from "@/scene/tree-geometry";

export type StageStats = {
	seed: number;
	look: LookName;
	branches: number;
	tubeVertices: number;
	twigSegments: number;
	leaves: number;
	height: number;
	spread: number;
	/** Milliseconds to grow the tree and build its geometry. */
	treeMs: number;
	/** Milliseconds to place the leaves and compute their light. */
	leavesMs: number;
	drawCalls: number;
	triangles: number;
};

export type Stage = {
	setSeed: (seed: number) => void;
	setLook: (look: LookName) => void;
	dispose: () => void;
};

export function createStage(container: HTMLElement, onStats: (stats: StageStats) => void): Stage {
	const renderer = new WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFSoftShadowMap;
	container.appendChild(renderer.domElement);

	const scene = new Scene();
	const fog = new Fog(new Color(), 25, 140);
	scene.fog = fog;
	scene.background = new Color();
	const sky = createSky();
	const ground = createGround();
	scene.add(sky, ground);

	const hemi = new HemisphereLight();
	scene.add(hemi);
	const sun = new DirectionalLight();
	sun.castShadow = true;
	sun.shadow.mapSize.set(4096, 4096);
	sun.shadow.camera.left = -13;
	sun.shadow.camera.right = 13;
	sun.shadow.camera.top = 13;
	sun.shadow.camera.bottom = -13;
	sun.shadow.camera.near = 1;
	sun.shadow.camera.far = 50;
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.02;
	scene.add(sun, sun.target);

	const camera = new PerspectiveCamera(40, 1, 0.1, 1000);
	camera.position.set(0, 3.2, 16);
	const controls = new OrbitControls(camera, renderer.domElement);
	controls.target.set(0, 3.2, 0);
	controls.enableDamping = true;
	controls.maxPolarAngle = Math.PI * 0.495;
	controls.minDistance = 2;
	controls.maxDistance = 60;

	const bark = new MeshStandardMaterial({ color: "#6b5a50", roughness: 0.92 });
	const twigMaterial = new LineBasicMaterial({ color: "#4e3f38" });
	const leafGeometry = createLeafGeometry();
	const leafTexture = createLeafTexture();
	const leafMaterial = createLeafMaterial(leafTexture);
	const leafDepth = createLeafDepthMaterial(leafTexture);

	const treeGroup = new Group();
	scene.add(treeGroup);
	let leafMesh: InstancedMesh | null = null;

	let seed = 1;
	let lookName: LookName = "summer";
	let tree: Tree | null = null;
	let leafSet: LeafSet | null = null;
	let base: Omit<StageStats, "drawCalls" | "triangles" | "leaves" | "leavesMs" | "look"> | null = null;
	let leavesMs = 0;
	let statsPending = false;

	const look = (): Look => looks[lookName];

	const clearTree = () => {
		for (const child of treeGroup.children) {
			if (child === leafMesh) continue;
			(child as Mesh | LineSegments).geometry.dispose();
		}
		treeGroup.clear();
		leafMesh?.dispose();
		leafMesh = null;
		leafSet = null;
	};

	const buildLeaves = () => {
		if (leafMesh) {
			treeGroup.remove(leafMesh);
			leafMesh.dispose();
			leafMesh = null;
		}
		if (!tree || !look().leaves) {
			leavesMs = 0;
			return;
		}
		const start = performance.now();
		leafSet ??= placeLeaves(tree, seed);
		computeLeafLight(leafSet, look().sunDirection);
		leavesMs = performance.now() - start;

		// The geometry is shared; the instance data lives on a clone so a rebuild leaves the shared one clean.
		const geometry = leafGeometry.clone();
		geometry.setAttribute("aTint", new InstancedBufferAttribute(leafSet.tints, 3));
		geometry.setAttribute("aCrown", new InstancedBufferAttribute(leafSet.crown, 3));
		geometry.setAttribute("aLight", new InstancedBufferAttribute(leafSet.light, 2));
		const mesh = new InstancedMesh(geometry, leafMaterial, leafSet.count);
		mesh.instanceMatrix.array.set(leafSet.matrices);
		mesh.instanceMatrix.needsUpdate = true;
		mesh.computeBoundingSphere();
		mesh.castShadow = true;
		mesh.customDepthMaterial = leafDepth;
		leafMesh = mesh;
		treeGroup.add(mesh);
	};

	const applyLook = () => {
		const l = look();
		(scene.background as Color).copy(l.horizon);
		fog.color.copy(l.horizon);
		fog.near = l.fogNear;
		fog.far = l.fogFar;
		const skyUniforms = (sky.material as ShaderMaterial).uniforms;
		skyUniforms.uZenith.value.copy(l.zenith);
		skyUniforms.uHorizon.value.copy(l.horizon);
		(ground.material as MeshStandardMaterial).color.copy(l.ground);
		hemi.color.copy(l.skyLight);
		hemi.groundColor.copy(l.ground);
		hemi.intensity = l.hemiIntensity;
		sun.color.copy(l.sunColor);
		sun.intensity = l.sunIntensity;
		sun.position.copy(l.sunDirection).normalize().multiplyScalar(25);
		sun.target.position.set(0, 0, 0);
		setLeafLight(leafMaterial, {
			sunDirection: l.sunDirection,
			sunColor: l.sunColor,
			sunIntensity: l.sunIntensity,
			skyColor: l.skyLight,
			groundColor: l.ground,
			hemiIntensity: l.hemiIntensity,
		});
	};

	const report = () => {
		statsPending = true;
	};

	const setSeed = (next: number) => {
		seed = next;
		clearTree();
		const start = performance.now();
		tree = growTree(seed);
		const tubes = buildTubes(tree);
		const twigs = buildTwigs(tree);
		const treeMs = performance.now() - start;
		const trunk = new Mesh(tubes, bark);
		trunk.castShadow = true;
		trunk.receiveShadow = true;
		treeGroup.add(trunk, new LineSegments(twigs, twigMaterial));
		controls.target.set(0, tree.height * 0.45, 0);
		base = {
			seed,
			branches: tree.branches.length,
			tubeVertices: tubes.getAttribute("position").count,
			twigSegments: twigs.getAttribute("position").count / 2,
			height: tree.height,
			spread: tree.spread,
			treeMs,
		};
		buildLeaves();
		report();
	};

	const setLook = (name: LookName) => {
		lookName = name;
		applyLook();
		buildLeaves();
		report();
	};

	const resize = () => {
		const { clientWidth: w, clientHeight: h } = container;
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
	};
	const observer = new ResizeObserver(resize);
	observer.observe(container);
	resize();
	applyLook();

	renderer.setAnimationLoop(() => {
		controls.update();
		renderer.render(scene, camera);
		if (statsPending && base) {
			onStats({
				...base,
				look: lookName,
				leaves: leafMesh ? leafMesh.count : 0,
				leavesMs,
				drawCalls: renderer.info.render.calls,
				triangles: renderer.info.render.triangles,
			});
			statsPending = false;
		}
	});

	return {
		setSeed,
		setLook,
		dispose: () => {
			renderer.setAnimationLoop(null);
			observer.disconnect();
			controls.dispose();
			clearTree();
			for (const mesh of [sky, ground]) {
				mesh.geometry.dispose();
				(mesh.material as ShaderMaterial | MeshStandardMaterial).dispose();
			}
			for (const disposable of [bark, twigMaterial, leafGeometry, leafTexture, leafMaterial, leafDepth]) {
				disposable.dispose();
			}
			renderer.dispose();
			renderer.domElement.remove();
		},
	};
}
