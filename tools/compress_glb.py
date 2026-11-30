"""
压缩 Meshy / Tripo 导出的 .glb（只用 numpy 和 PIL，不需要额外安装）。

做法：
  1. 减面：把"位置相近、贴图坐标也相近"的顶点合并成一个（网格聚类），去掉退化的三角形。
     同时比较贴图坐标，贴图接缝处不会被合并，颜色不会错位。
  2. 贴图：统一转成 JPEG，粗糙度和法线贴图可以缩小。

用法：
  python3 tools/compress_glb.py 输入.glb 输出.glb [--grid 600] [--uvgrid 1024] [--color 2048] [--other 1024] [--keepgeo] [--noquant]
  grid 越小，面数越少（越糊）；先试默认值，再看效果调整。
  默认还会"量化"网格（KHR_mesh_quantization：坐标存成 16 位整数、法线 8 位），体积再减一半多。
  --keepgeo：不减面（只压贴图）；--noquant：不量化（代码要直接改顶点的模型用，比如奶蛋的伸嘴变形）。
"""
import argparse
import json
import struct
from io import BytesIO

import numpy as np
from PIL import Image

COMP = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_glb(path):
    d = open(path, 'rb').read()
    jlen = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jlen])
    blen = struct.unpack('<I', d[20 + jlen:24 + jlen])[0]
    binc = d[28 + jlen:28 + jlen + blen]
    return j, binc


def accessor(j, binc, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    n = NCOMP[a['type']]
    arr = np.frombuffer(binc, dtype=COMP[a['componentType']], count=a['count'] * n, offset=off)
    return arr.reshape(-1, n) if n > 1 else arr


def image_bytes(j, binc, i):
    bv = j['bufferViews'][j['images'][i]['bufferView']]
    off = bv.get('byteOffset', 0)
    return binc[off:off + bv['byteLength']]


def cluster(pos, uv, nrm, idx, grid, uvgrid):
    lo = pos.min(0)
    cell = (pos.max(0) - lo).max() / grid
    qp = np.floor((pos - lo) / cell).astype(np.int64)
    qu = np.floor(uv * uvgrid).astype(np.int64)
    # 位置：同一个格子里的顶点共用同一个坐标（贴图接缝两边也一样，不会裂开）
    _, pinv, pcount = np.unique(qp, axis=0, return_inverse=True, return_counts=True)
    pinv = pinv.reshape(-1)
    pmean = np.zeros((pcount.shape[0], 3), np.float64)
    np.add.at(pmean, pinv, pos)
    pmean /= pcount[:, None]
    # 顶点：位置格子 + 贴图坐标格子都相同才合并（接缝处保留两份贴图坐标）
    key = np.concatenate([pinv[:, None], qu], axis=1)
    _, inv, counts = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    k = counts.shape[0]

    def mean(a):
        out = np.zeros((k, a.shape[1]), np.float64)
        np.add.at(out, inv, a)
        return out / counts[:, None]

    first = np.zeros(k, np.int64)
    first[inv] = np.arange(len(inv))
    npos = pmean[pinv[first]].astype(np.float32)
    nuv = mean(uv).astype(np.float32)
    nn = mean(nrm)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
    tri = inv[idx.reshape(-1, 3)]
    # 三个角落进同一个或两个位置格子的三角形面积为零，去掉
    pt = pinv[idx.reshape(-1, 3)]
    ok = (pt[:, 0] != pt[:, 1]) & (pt[:, 1] != pt[:, 2]) & (pt[:, 0] != pt[:, 2])
    tri = tri[ok]
    # 去掉重复的三角形（保留原来的朝向）
    keep = np.unique(np.sort(tri, axis=1), axis=0, return_index=True)[1]
    tri = tri[np.sort(keep)]
    return npos, nuv, nn.astype(np.float32), tri.astype(np.uint32)


def to_jpeg(raw, size, quality):
    im = Image.open(BytesIO(raw)).convert('RGB')
    if size and max(im.size) > size:
        im = im.resize((size, size), Image.LANCZOS)
    b = BytesIO()
    im.save(b, 'JPEG', quality=quality, optimize=True)
    return b.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--grid', type=int, default=600)
    ap.add_argument('--uvgrid', type=int, default=1024)
    ap.add_argument('--color', type=int, default=2048)
    ap.add_argument('--other', type=int, default=1024)
    ap.add_argument('--keepgeo', action='store_true')
    ap.add_argument('--noquant', action='store_true')
    a = ap.parse_args()

    j, binc = read_glb(a.src)
    assert len(j['meshes']) == 1 and len(j['meshes'][0]['primitives']) == 1, '目前只支持单网格单材质的模型'
    prim = j['meshes'][0]['primitives'][0]
    at = prim['attributes']
    pos = accessor(j, binc, at['POSITION']).astype(np.float64)
    uv = accessor(j, binc, at['TEXCOORD_0']).astype(np.float64)
    nrm = accessor(j, binc, at['NORMAL']).astype(np.float64)
    idx = accessor(j, binc, prim['indices']).astype(np.int64)
    print(f'原始：{len(pos)} 顶点，{len(idx) // 3} 三角面')
    if a.keepgeo:
        npos, nuv, nn, tri = pos.astype(np.float32), uv.astype(np.float32), nrm.astype(np.float32), idx.reshape(-1, 3).astype(np.uint32)
    else:
        npos, nuv, nn, tri = cluster(pos, uv, nrm, idx, a.grid, a.uvgrid)
    print(f'压缩后：{len(npos)} 顶点，{len(tri)} 三角面')

    # 贴图：基础色保留大一点，其余缩小
    mat = j['materials'][0]
    color_img = j['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
    imgs = []
    for i in range(len(j['images'])):
        raw = image_bytes(j, binc, i)
        imgs.append(to_jpeg(raw, a.color if i == color_img else a.other, 85 if i == color_img else 90))

    # 重新打包
    chunks = []
    views = []

    def add(b):
        off = sum(len(c) for c in chunks)
        pad = (-len(b)) % 4
        chunks.append(b + b'\0' * pad)
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(b)})
        return len(views) - 1

    acc = []

    def add_acc(arr, typ, comp, target=None, minmax=False):
        v = add(arr.tobytes())
        if target:
            views[v]['target'] = target
        x = {'bufferView': v, 'componentType': comp, 'count': len(arr), 'type': typ}
        if minmax:
            x['min'] = arr.min(0).tolist()
            x['max'] = arr.max(0).tolist()
        acc.append(x)
        return len(acc) - 1

    node = next(n for n in j['nodes'] if n.get('mesh') == 0)
    # Meshy 导出的节点常带一个单位矩阵，去掉它才能放量化用的缩放和平移
    if node.get('matrix') == [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]:
        del node['matrix']
    quant = not a.noquant and not any(k in node for k in ('matrix', 'rotation', 'scale', 'translation')) and nuv.min() >= 0 and nuv.max() <= 1
    if quant:
        # 坐标：16 位整数，节点上记录缩放和平移还原
        lo, hi = npos.min(0), npos.max(0)
        c = (lo + hi) / 2
        sc = float((hi - lo).max()) / 65000 or 1.0
        qp = np.round((npos - c) / sc).astype(np.int16)
        node['translation'] = c.astype(float).tolist()
        node['scale'] = [sc, sc, sc]
        ip = add_acc(qp, 'VEC3', 5122, 34962, True)
        # 法线：8 位，每个顶点补一个字节对齐到 4
        qn = np.zeros((len(nn), 4), np.int8)
        qn[:, :3] = np.round(nn * 127)
        v = add(qn.tobytes())
        views[v].update(target=34962, byteStride=4)
        acc.append({'bufferView': v, 'componentType': 5120, 'normalized': True, 'count': len(nn), 'type': 'VEC3'})
        inn = len(acc) - 1
        # 贴图坐标：16 位
        iu = add_acc(np.round(nuv * 65535).astype(np.uint16), 'VEC2', 5123, 34962)
        acc[iu]['normalized'] = True
        j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', [])) | {'KHR_mesh_quantization'})
        j['extensionsRequired'] = sorted(set(j.get('extensionsRequired', [])) | {'KHR_mesh_quantization'})
    else:
        ip = add_acc(npos, 'VEC3', 5126, 34962, True)
        iu = add_acc(nuv, 'VEC2', 5126, 34962)
        inn = add_acc(nn, 'VEC3', 5126, 34962)
    flat = tri.reshape(-1)
    ii = add_acc(flat.astype(np.uint16), 'SCALAR', 5123, 34963) if len(npos) < 65536 else add_acc(flat, 'SCALAR', 5125, 34963)
    for i, im in enumerate(imgs):
        j['images'][i] = {'mimeType': 'image/jpeg', 'bufferView': add(im)}
    prim['attributes'] = {'POSITION': ip, 'TEXCOORD_0': iu, 'NORMAL': inn}
    prim['indices'] = ii
    # 去掉网格上多余的附加数据（有的模型带了几 MB 的 extras）
    j['meshes'][0] = {'primitives': [prim]}
    j['accessors'] = acc
    j['bufferViews'] = views
    binb = b''.join(chunks)
    j['buffers'] = [{'byteLength': len(binb)}]
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    out = b''.join([
        struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)),
        struct.pack('<II', len(js), 0x4E4F534A), js,
        struct.pack('<II', len(binb), 0x004E4942), binb,
    ])
    open(a.dst, 'wb').write(out)
    print(f'输出 {a.dst}：{len(out) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
