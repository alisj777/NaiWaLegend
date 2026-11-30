"""
超大白膜（几百万面）先粗减面，再交给 Blender（Blender 减几百万面要几十分钟）。
只用 numpy：按格子合并相近的顶点，去掉退化三角形。只保留位置和三角形（白膜没有贴图坐标）。
  python3 tools/predecimate.py 输入.glb 输出.glb [--grid 400]
grid 越大保留的细节越多；400 大概剩几十万面。
"""
import argparse
import json
import struct
import sys

import numpy as np

sys.path.insert(0, __file__.rsplit('/', 1)[0])
from compress_glb import accessor, read_glb  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--grid', type=int, default=400)
    a = ap.parse_args()
    j, binc = read_glb(a.src)
    prim = j['meshes'][0]['primitives'][0]
    pos = accessor(j, binc, prim['attributes']['POSITION']).astype(np.float64)
    idx = accessor(j, binc, prim['indices']).astype(np.int64).reshape(-1, 3)
    print(f'原始：{len(pos)} 顶点，{len(idx)} 三角面')
    lo = pos.min(0)
    cell = (pos.max(0) - lo).max() / a.grid
    q = np.floor((pos - lo) / cell).astype(np.int64)
    _, inv, cnt = np.unique(q, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    npos = np.zeros((len(cnt), 3))
    np.add.at(npos, inv, pos)
    npos /= cnt[:, None]
    tri = inv[idx]
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri = tri[ok]
    tri = tri[np.sort(np.unique(np.sort(tri, axis=1), axis=0, return_index=True)[1])]
    npos = npos.astype(np.float32)
    flat = tri.astype(np.uint32).ravel()
    print(f'粗减后：{len(npos)} 顶点，{len(tri)} 三角面')
    b_pos = npos.tobytes()
    b_idx = flat.tobytes()
    binb = b_pos + b'\0' * ((-len(b_pos)) % 4) + b_idx
    off = len(b_pos) + (-len(b_pos)) % 4
    out = {
        'asset': {'version': '2.0'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': len(npos), 'type': 'VEC3', 'min': npos.min(0).tolist(), 'max': npos.max(0).tolist()},
            {'bufferView': 1, 'componentType': 5125, 'count': len(flat), 'type': 'SCALAR'},
        ],
        'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(b_pos)}, {'buffer': 0, 'byteOffset': off, 'byteLength': len(b_idx)}],
        'buffers': [{'byteLength': len(binb)}],
    }
    # 保留原来节点上的变换（Meshy 有时带一个矩阵）
    node = next((n for n in j['nodes'] if n.get('mesh') == 0), {})
    for k in ('matrix', 'rotation', 'scale', 'translation'):
        if k in node:
            out['nodes'][0][k] = node[k]
    js = json.dumps(out, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    binb += b'\0' * ((-len(binb)) % 4)
    data = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binb), 0x004E4942) + binb
    open(a.dst, 'wb').write(data)
    print(f'输出 {a.dst}：{len(data) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
