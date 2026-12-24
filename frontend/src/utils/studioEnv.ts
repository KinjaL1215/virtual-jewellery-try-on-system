import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Generates a high-contrast jewelry studio PMREM environment map.
 * Combines RoomEnvironment with crisp bright softbox strips and dark contrast
 * panels so gold, platinum, and faceted gemstones produce realistic specular glints.
 */
export function createJewelryStudioEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const studioScene = new THREE.Scene();
  const room = new RoomEnvironment();
  studioScene.add(room);

  const softboxBright = new THREE.MeshBasicMaterial({
    color: new THREE.Color(6.5, 6.2, 5.8),
    side: THREE.DoubleSide,
  });
  const softboxCool = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.2, 4.8, 6.2),
    side: THREE.DoubleSide,
  });
  const darkBaffle = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.03, 0.03, 0.04),
    side: THREE.DoubleSide,
  });

  // Overhead key softbox strip
  const topStrip = new THREE.Mesh(new THREE.PlaneGeometry(10, 4), softboxBright);
  topStrip.position.set(0, 7.5, 2.5);
  topStrip.rotation.x = Math.PI / 2;
  studioScene.add(topStrip);

  // Side accent strips for crisp metallic edge highlights
  const leftStrip = new THREE.Mesh(new THREE.PlaneGeometry(3, 8), softboxCool);
  leftStrip.position.set(-7.5, 2, 3);
  leftStrip.rotation.y = Math.PI / 2;
  studioScene.add(leftStrip);

  const rightStrip = new THREE.Mesh(new THREE.PlaneGeometry(3, 8), softboxBright);
  rightStrip.position.set(7.5, 2, 3);
  rightStrip.rotation.y = -Math.PI / 2;
  studioScene.add(rightStrip);

  // Dark contrast baffles so gold & silver show rich dark-to-bright gradients
  const frontBaffle = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), darkBaffle);
  frontBaffle.position.set(0, -4.5, 7);
  studioScene.add(frontBaffle);

  const envTex = pmrem.fromScene(studioScene, 0.025).texture;

  topStrip.geometry.dispose();
  leftStrip.geometry.dispose();
  rightStrip.geometry.dispose();
  frontBaffle.geometry.dispose();
  softboxBright.dispose();
  softboxCool.dispose();
  darkBaffle.dispose();
  room.dispose();
  pmrem.dispose();

  return envTex;
}
