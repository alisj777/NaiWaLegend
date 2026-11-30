import * as THREE from 'three';

/** 用场景网格里朝上的面做一张地面高度图，奶蛋走路时贴着地面 */
export function heightMap(field: THREE.Object3D, N = 160) {
  const box = new THREE.Box3().setFromObject(field);
  const h = new Float32Array(N * N).fill(Infinity);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  field.updateMatrixWorld(true);
  field.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    const nr = m.geometry.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      n.fromBufferAttribute(nr, i).applyMatrix3(nm).normalize();
      if (n.y < 0.6) continue;
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      const gx = Math.floor(((v.x - box.min.x) / (box.max.x - box.min.x)) * (N - 1));
      const gz = Math.floor(((v.z - box.min.z) / (box.max.z - box.min.z)) * (N - 1));
      const k = gz * N + gx;
      if (v.y < h[k]) h[k] = v.y;
    }
  });
  // 空格子用邻居填上
  for (let pass = 0; pass < 4; pass++)
    for (let k = 0; k < N * N; k++) {
      if (h[k] !== Infinity) continue;
      const nb = [k - 1, k + 1, k - N, k + N].filter((j) => j >= 0 && j < N * N && h[j] !== Infinity);
      if (nb.length) h[k] = nb.reduce((s, j) => s + h[j], 0) / nb.length;
    }
  return (x: number, z: number) => {
    const fx = THREE.MathUtils.clamp(((x - box.min.x) / (box.max.x - box.min.x)) * (N - 1), 0, N - 1.001);
    const fz = THREE.MathUtils.clamp(((z - box.min.z) / (box.max.z - box.min.z)) * (N - 1), 0, N - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const g = (a: number, b: number) => (h[b * N + a] === Infinity ? 0 : h[b * N + a]);
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(g(ix, iz), g(ix + 1, iz), tx), THREE.MathUtils.lerp(g(ix, iz + 1), g(ix + 1, iz + 1), tx), tz);
  };
}

