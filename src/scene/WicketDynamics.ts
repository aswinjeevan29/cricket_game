import type { Mesh, Vector3 } from 'three';
import type { World, RigidBody } from '@dimforge/rapier3d-compat';

type Piece = { mesh: Mesh; vel: Vector3; angVel: Vector3 };
type Physics = typeof import('@dimforge/rapier3d-compat');
let rapier: Physics | undefined;
const ready = import('@dimforge/rapier3d-compat').then(async module => {
  await module.init();
  rapier = module;
}).catch(() => {
  // Keep the lightweight ballistic animation on devices without WASM.
});

export class WicketDynamics {
  private world?: World;
  private parts: { body: RigidBody; mesh: Mesh }[] = [];
  private elapsed = 0;

  constructor() { void ready; }

  launch(pieces: Piece[]) {
    if (!rapier) return;
    this.reset();
    const R = rapier;
    const world = this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 120;
    world.createCollider(R.ColliderDesc.cuboid(16, 0.1, 16).setTranslation(0, -0.078, 0).setFriction(0.72));
    this.parts = pieces.map(({ mesh, vel, angVel }, i) => {
      const {x,y,z} = mesh.position;
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y,z)
        .setRotation(mesh.quaternion).setLinvel(vel.x,vel.y,vel.z).setAngvel(angVel)
        .setCcdEnabled(true).setAngularDamping(0.84).setLinearDamping(0.38));
      const shape = i < 3 ? R.ColliderDesc.cylinder(0.3555,0.019) : R.ColliderDesc.cylinder(0.052,0.013);
      world.createCollider(shape.setRestitution(0.31).setFriction(0.64).setDensity(640), body);
      return {body, mesh};
    });
  }

  step(dt: number) {
    if (!this.world) return false;
    this.elapsed += dt;
    while (this.elapsed >= this.world.timestep) {
      this.elapsed -= this.world.timestep;
      this.world.step();
    }
    for (const { mesh, body } of this.parts) {
      mesh.position.copy(body.translation());
      mesh.quaternion.copy(body.rotation());
    }
    return true;
  }

  reset() {
    this.world?.free();
    this.world = undefined;
    this.parts = [];
    this.elapsed = 0;
  }

  dispose() { this.reset(); }
}
