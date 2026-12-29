"""Shrink a mover's PNG base colour to a high-quality JPEG, in place. Needs ffmpeg. Usage: python3 jpegbase.py <file.glb>"""
import json
import struct
import subprocess
import sys

path = sys.argv[1]
with open(path, 'rb') as source:
    data = source.read()
n = struct.unpack('<I', data[12:16])[0]
gltf, blob = json.loads(data[20:20 + n]), data[28 + n:]
views = gltf['bufferViews']
parts = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in views]
base = gltf['images'][gltf['textures'][gltf['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]
png = parts[base['bufferView']]
if base['mimeType'] != 'image/png' or png[25] != 2:  # colour type 2 = RGB, no transparency to lose
    sys.exit('base colour is not an opaque PNG: nothing to do')
jpeg = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-pix_fmt', 'yuvj444p', '-q:v', '2', '-f', 'mjpeg', '-'], input=png, capture_output=True, check=True).stdout
parts[base['bufferView']], base['mimeType'] = jpeg, 'image/jpeg'
out = b''
for view, part in zip(views, parts):
    out += b'\0' * (-len(out) % 4)
    view.update(byteOffset=len(out), byteLength=len(part))
    out += part
out += b'\0' * (-len(out) % 4)
gltf['buffers'][0]['byteLength'] = len(out)
head = json.dumps(gltf, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
with open(path, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(out)) + struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(out), b'BIN\0') + out)
print(f'{len(data)} -> {28 + len(head) + len(out)} bytes')
