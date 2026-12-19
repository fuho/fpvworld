import * as T from "three";

// Preserve the original k=7 CPU arrays used by the interior sections.
// Vertex fetch interpolates the two exact subdivision parents at k=8.
export class RefinedGlobe {
  geometry = new T.BufferGeometry();
  maps = new Map<string, T.DataTexture>();
  constructor(
    private coarse: T.BufferGeometry,
    grid: T.BufferGeometry,
    parents: Uint32Array,
    uniforms: Record<string, T.IUniform>,
  ) {
    const count = grid.getAttribute("position").count;
    const hydro = grid.getAttribute("hydro");
    this.geometry.setIndex(grid.index);
    this.geometry.setAttribute("position", grid.getAttribute("position"));
    this.geometry.setAttribute("hydro", hydro);
    const start = coarse.getAttribute("startingHeight");
    const initial = new Float32Array(count);
    for (let i = 0; i < count; i++)
      initial[i] =
        0.5 * (start.getX(parents[2 * i]) + start.getX(parents[2 * i + 1]));
    this.geometry.setAttribute(
      "startingHeight",
      new T.BufferAttribute(initial, 1),
    );
    this.geometry.setAttribute(
      "parents",
      new T.BufferAttribute(Float32Array.from(parents), 2),
    );
    for (const name of [
      "eraA",
      "eraB",
      "climate",
      "humidity",
      "weather",
      "advances",
    ]) {
      const attr = coarse.getAttribute(name);
      const height = Math.ceil(attr.count / 512);
      const map = new T.DataTexture(
        new Float32Array(height * 512 * attr.itemSize),
        512,
        height,
        attr.itemSize === 2 ? T.RGFormat : T.RGBAFormat,
        T.FloatType,
      );
      map.magFilter = map.minFilter = T.NearestFilter;
      this.maps.set(name, map);
      uniforms[name + "Map"].value = map;
      this.refresh(name);
    }
    document.getElementById("viewport")!.dataset.globe = String(count);
  }
  refresh(name: string) {
    const map = this.maps.get(name)!;
    map.image.data!.set(this.coarse.getAttribute(name).array);
    map.needsUpdate = true;
  }
  dispose() {
    this.geometry.dispose();
    this.maps.forEach((tex) => tex.dispose());
  }
}
export const vertexFetch = `
#ifdef REFINED
attribute vec2 parents;
attribute vec4 hydro;
uniform float geologic;
uniform sampler2D eraAMap,eraBMap,climateMap,humidityMap,weatherMap,advancesMap;
vec3 parentColors(sampler2D source){
 ivec2 id=ivec2(parents);
 return .5*(palette(texelFetch(source,ivec2(id.x%512,id.x/512),0).z)+palette(texelFetch(source,ivec2(id.y%512,id.y/512),0).z));
}
vec4 lookupPair(sampler2D source){
 ivec2 id=ivec2(parents);
 return .5*(texelFetch(source,ivec2(id.x%512,id.x/512),0)+texelFetch(source,ivec2(id.y%512,id.y/512),0));
}
#else
attribute vec4 eraA,eraB,climate,humidity,weather;
attribute vec2 advances;
#endif
`;
