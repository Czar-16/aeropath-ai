import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Object3D, Vector3 } from "three";
import type { Group } from "three";
import type { Aabb, Point3 } from "../../../src/geometry.ts";
import type { Obstacle } from "../../../src/contracts.ts";
import { toView } from "../../../src/studio/coordinates.ts";
import { boxSize, routePlaybackPose, viewMetrics } from "./viewport-model";
import type { CanvasSceneProps, PlaybackPose } from "./viewport-model";

const horizontal = [-Math.PI / 2, 0, 0] as const;
const ink = "#242f47";
const obstaclePaint = [
  { walls: "#eba382", cap: "#fa8963", glass: "#9d584e" },
  { walls: "#b7aceb", cap: "#a58ae7", glass: "#65589c" },
  { walls: "#9cb8ea", cap: "#759beb", glass: "#4f6f9e" },
  { walls: "#efd48a", cap: "#ecca6b", glass: "#9d713c" },
] as const;

function obstacleColor(obstacle: Obstacle) {
  const seed = Array.from(obstacle.id).reduce((sum, character) => sum + character.charCodeAt(0), 0);
  return obstaclePaint[seed % obstaclePaint.length];
}

export function PlaygroundTerrain({ bounds }: { bounds: Aabb }) {
  const { center, size, span } = viewMetrics(bounds);
  const [x, width] = size;
  const [cx, cy] = center;
  const floor = bounds.min[2];
  const thickness = span * .07;
  const edge = span * .015;
  return <group position={toView([cx, cy, floor])}>
    <mesh position={[0, -thickness * .67, 0]}>
      <boxGeometry args={[x + edge * 1.7, thickness * .69, width + edge * 1.7]} />
      <meshLambertMaterial color="#71a98b" />
    </mesh>
    <mesh position={[0, -thickness * .17, 0]} receiveShadow>
      <boxGeometry args={[x + edge * 2.3, thickness * .32, width + edge * 2.3]} />
      <meshLambertMaterial color="#aed69e" />
    </mesh>
    <mesh position={[0, -span * .00044, 0]} rotation={horizontal} receiveShadow>
      <planeGeometry args={[x, width]} />
      <meshLambertMaterial color="#b9dfa1" />
    </mesh>
    {[.25, .5, .75].map((fraction, index) => (
      <group key={fraction} position={[(fraction - .5) * x, -span * .00023, (index === 1 ? .31 : -.31) * width]}>
        <mesh rotation={horizontal} receiveShadow>
          <planeGeometry args={[x * .18, width * .18]} />
          <meshLambertMaterial color={index === 1 ? "#add092" : "#cde7aa"} />
        </mesh>
        <mesh rotation={horizontal} position={[x * .06, span * .00015, -width * .04]}>
          <planeGeometry args={[x * .055, width * .035]} />
          <meshBasicMaterial color="#eee9b4" />
        </mesh>
      </group>
    ))}
  </group>;
}

export function PlaygroundLight({ bounds }: { bounds: Aabb }) {
  const { center, span } = viewMetrics(bounds);
  const [x, y, z] = toView(center);
  const target = useMemo(() => {
    const object = new Object3D();
    object.position.set(x, y, z);
    return object;
  }, [x, y, z]);
  return <>
    <primitive object={target} />
    <hemisphereLight color="#fff8ef" groundColor="#b6bcf1" intensity={1.8} />
    <directionalLight color="#fff7e4" intensity={1.85} position={[x - span * .7, y + span * 1.4, z + span * .7]}
      target={target} castShadow shadow-mapSize={[1024, 1024]} shadow-normalBias={span * .002}
      shadow-radius={3} shadow-intensity={.68}
      shadow-camera-left={-span} shadow-camera-right={span} shadow-camera-top={span} shadow-camera-bottom={-span}
      shadow-camera-near={.01} shadow-camera-far={span * 4} />
  </>;
}

export function PlaygroundBuilding({ obstacle, selected, onSelect }: {
  obstacle: Obstacle; selected: boolean; onSelect?: CanvasSceneProps["onSelectObstacle"];
}) {
  const [x, y, z] = boxSize(obstacle);
  const paint = obstacleColor(obstacle);
  const showDetail = Math.min(x, y, z) > .12;
  return <group scale={[x, z, y]} onClick={onSelect && ((event) => { event.stopPropagation(); onSelect(obstacle.id); })}>
    <mesh position={[0, -.04, 0]} castShadow receiveShadow>
      <boxGeometry args={[.965, .92, .965]} />
      <meshLambertMaterial color={paint.walls} emissive={selected ? "#633f95" : "#000000"} emissiveIntensity={.18} />
    </mesh>
    <mesh position={[0, .4, 0]} castShadow receiveShadow>
      <boxGeometry args={[1, .2, 1]} />
      <meshLambertMaterial color={paint.cap} />
    </mesh>
    {showDetail && <>
      <mesh position={[0, -.423, 0]} receiveShadow>
        <boxGeometry args={[.993, .154, .993]} />
        <meshLambertMaterial color={paint.cap} />
      </mesh>
      {[-1, 1].map((face) => (
        <group key={face}>
          <mesh position={[0, .038, face * .483]}>
            <boxGeometry args={[.55, .25, .016]} />
            <meshLambertMaterial color={paint.glass} />
          </mesh>
          <mesh position={[face * .483, .038, 0]}>
            <boxGeometry args={[.016, .25, .55]} />
            <meshLambertMaterial color={paint.glass} />
          </mesh>
          <mesh position={[face * .105, .038, face * .492]}>
            <boxGeometry args={[.035, .25, .006]} />
            <meshLambertMaterial color={paint.walls} />
          </mesh>
        </group>
      ))}
      <mesh position={[-.21, .499, -.2]} rotation={horizontal}>
        <planeGeometry args={[.32, .24]} />
        <meshLambertMaterial color={paint.walls} />
      </mesh>
    </>}
  </group>;
}

const pods = [[-.69, -.66], [.69, -.66], [-.69, .66], [.69, .66]] as const;
const forward = new Vector3(0, 0, 1);
const direction = new Vector3();

function orient(group: Group, pose: PlaybackPose) {
  group.position.set(...toView(pose.point));
  direction.set(...toView(pose.direction));
  if (direction.lengthSq() > 1e-9) group.quaternion.setFromUnitVectors(forward, direction.normalize());
}

function Drone({ drone, span }: { drone: React.RefObject<Group | null>; span: number }) {
  return <group ref={drone} scale={span * .039}>
    {[-1, 1].map((sign) => (
      <mesh key={sign} rotation={[0, sign * Math.PI / 4, 0]}>
        <boxGeometry args={[.16, .13, 1.94]} />
        <meshLambertMaterial color={ink} />
      </mesh>
    ))}
    <mesh>
      <sphereGeometry args={[.48, 10, 6]} />
      <meshLambertMaterial color="#fff8df" />
    </mesh>
    <mesh position={[0, .06, .36]} scale={[.36, .31, .22]}>
      <sphereGeometry args={[1, 10, 6]} />
      <meshLambertMaterial color="#4463de" />
    </mesh>
    {pods.map(([x, z], index) => (
      <group key={index} position={[x, 0, z]}>
        <mesh position={[0, .01, 0]}>
          <cylinderGeometry args={[.36, .31, .15, 12]} />
          <meshLambertMaterial color={index > 1 ? "#ff9b71" : "#8c9ff2"} />
        </mesh>
        <mesh position={[0, .1, 0]}>
          <cylinderGeometry args={[.27, .27, .035, 14]} />
          <meshBasicMaterial color={ink} />
        </mesh>
        <mesh position={[0, .124, 0]} rotation={[0, (index + 1) * .9, 0]}>
          <boxGeometry args={[.11, .035, .45]} />
          <meshBasicMaterial color="#f5f1d9" />
        </mesh>
      </group>
    ))}
  </group>;
}

type Route = NonNullable<CanvasSceneProps["routes"]>[number];

export function FlightDrone({ pose, route, start, goal, span }: {
  pose?: PlaybackPose; route?: Route; start: Point3; goal: Point3; span: number;
}) {
  const drone = useRef<Group>(null);
  const motion = useRef({ started: false, elapsed: 0, visible: false, allowed: false });
  const preview = pose === undefined;
  const invalidate = useThree((state) => state.invalidate);
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    if (pose) invalidate();
  }, [pose, invalidate]);
  useEffect(() => {
    if (!preview) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      motion.current.allowed = !preference.matches;
      invalidate();
    };
    updatePreference();
    preference.addEventListener("change", updatePreference);
    const observer = new IntersectionObserver(([entry]) => {
      motion.current.visible = entry.isIntersecting;
      if (entry.isIntersecting) invalidate();
    }, { threshold: .35 });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", updatePreference);
    };
  }, [canvas, invalidate, preview]);
  useFrame((_, delta) => {
    if (!drone.current) return;
    const flight = motion.current;
    const duration = 3.6;
    if (pose) {
      orient(drone.current, pose);
    } else if (!route || !flight.allowed) {
      orient(drone.current, routePlaybackPose([start, goal], 0, 0));
    } else {
      if (flight.visible && flight.elapsed < duration) {
        flight.elapsed = Math.min(duration, flight.elapsed + (flight.started ? Math.min(delta, .08) : 0));
        flight.started = true;
        if (flight.elapsed < duration) invalidate();
      }
      orient(drone.current, routePlaybackPose(route.waypoints, route.metrics.length_m, flight.elapsed / duration));
    }
  });
  return <Drone drone={drone} span={span} />;
}
