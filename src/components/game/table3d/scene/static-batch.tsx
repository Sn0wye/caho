'use client';

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  type Group,
  InstancedMesh,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type Texture,
  Vector3
} from 'three';
import { roomLight } from './lighting';

// The room is dozens of small props that never move. Drawing each one costs a
// draw call per frame, and lighting them costs shading on most of the screen's
// pixels. So the room is written as plain JSX, mounted once, then folded into
// one mesh per look, with its light computed on the way:
//
//   meshLambertMaterial   matte: light baked into the vertices, drawn unlit
//   meshBasicMaterial     glowing: drawn as is
//   meshStandardMaterial  metal and glass: stays live, for its reflections

type Bucket = {
  material: Material;
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
};

const point = new Vector3();
const normal = new Vector3();
const world = new Matrix4();
const instance = new Matrix4();
const normalMatrix = new Matrix3();
const light = new Color();
const tint = new Color();

type Source = MeshBasicMaterial | MeshLambertMaterial | MeshStandardMaterial;

// Materials that look the same once their colour lives in the vertices.
function lookOf(material: Source): string {
  const parts: unknown[] = [
    material.map?.uuid,
    material.side,
    material.toneMapped,
    material.transparent,
    material.blending,
    material.alphaTest
  ];
  if (material instanceof MeshStandardMaterial) {
    // Close enough is the same metal.
    parts.push(
      'live',
      Math.round(material.roughness * 5),
      Math.round(material.metalness * 2),
      Math.round(material.envMapIntensity * 2)
    );
  }
  return parts.join('|');
}

function materialFor(source: Source): Material {
  const shared = {
    map: source.map as Texture | null,
    side: source.side,
    toneMapped: source.toneMapped,
    transparent: source.transparent,
    blending: source.blending,
    depthWrite: source.depthWrite,
    alphaTest: source.alphaTest,
    vertexColors: true
  };
  if (source instanceof MeshStandardMaterial) {
    return new MeshStandardMaterial({
      ...shared,
      roughness: source.roughness,
      metalness: source.metalness,
      envMap: source.envMap,
      envMapIntensity: source.envMapIntensity
    });
  }
  return new MeshBasicMaterial(shared);
}

function addMesh(bucket: Bucket, mesh: Mesh, matrix: Matrix4, color: Color) {
  const { geometry } = mesh;
  const material = mesh.material as Source;
  const position = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const start = bucket.positions.length / 3;
  normalMatrix.getNormalMatrix(matrix);
  const emissive =
    material instanceof MeshLambertMaterial
      ? light.copy(material.emissive).multiplyScalar(material.emissiveIntensity)
      : null;
  const [er, eg, eb] = emissive ? [emissive.r, emissive.g, emissive.b] : [];
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix);
    normal
      .fromBufferAttribute(normals, i)
      .applyMatrix3(normalMatrix)
      .normalize();
    bucket.positions.push(point.x, point.y, point.z);
    bucket.normals.push(normal.x, normal.y, normal.z);
    bucket.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    if (er === undefined) bucket.colors.push(color.r, color.g, color.b);
    else {
      roomLight(point, normal, light);
      bucket.colors.push(
        color.r * light.r + er,
        color.g * light.g + (eg ?? 0),
        color.b * light.b + (eb ?? 0)
      );
    }
  }
  const { index } = geometry;
  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i++) {
    bucket.indices.push(start + (index ? index.getX(i) : i));
  }
}

function fold(root: Group): Mesh[] {
  root.updateWorldMatrix(true, true);
  const buckets = new Map<string, Bucket>();
  root.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const material = object.material as Source;
    const look = lookOf(material);
    let bucket = buckets.get(look);
    if (!bucket) {
      bucket = {
        material: materialFor(material),
        positions: [],
        normals: [],
        uvs: [],
        colors: [],
        indices: []
      };
      buckets.set(look, bucket);
    }
    if (object instanceof InstancedMesh) {
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, instance);
        world.multiplyMatrices(object.matrixWorld, instance);
        tint.copy(material.color);
        if (object.instanceColor) {
          object.getColorAt(i, light);
          tint.multiply(light);
        }
        addMesh(bucket, object, world, tint);
      }
    } else addMesh(bucket, object, object.matrixWorld, material.color);
  });
  return [...buckets.values()].map(bucket => {
    const geometry = new BufferGeometry();
    const set = (name: string, values: number[], size: number) =>
      geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    set('position', bucket.positions, 3);
    set('normal', bucket.normals, 3);
    set('uv', bucket.uvs, 2);
    set('color', bucket.colors, 3);
    geometry.setIndex(bucket.indices);
    const mesh = new Mesh(geometry, bucket.material);
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => undefined;
    return mesh;
  });
}

/**
 * Folds everything inside into a few meshes, once: for scenery that never
 * moves, changes or takes the pointer. The group must sit at the origin.
 *
 * @example
 * <StaticBatch><BarWall /><Lounge /></StaticBatch>
 */
export function StaticBatch({ children }: { children: ReactNode }) {
  const source = useRef<Group>(null);
  const [meshes, setMeshes] = useState<Mesh[] | null>(null);

  // After the children's own layout effects placed their instances.
  useLayoutEffect(() => {
    if (source.current) setMeshes(fold(source.current));
  }, []);

  useEffect(
    () => () => {
      for (const mesh of meshes ?? []) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
      }
    },
    [meshes]
  );

  if (!meshes) return <group ref={source}>{children}</group>;
  return meshes.map(mesh => (
    <primitive key={mesh.uuid} object={mesh} dispose={null} />
  ));
}
