import * as T from "three";
export const uniforms = (
  data: Record<string, any>,
): Record<string, T.IUniform> =>
  Object.fromEntries(Object.entries(data).map(([k, value]) => [k, { value }]));
export function release(group: T.Group) {
  group.traverse((m: any) => {
    m.geometry?.dispose();
    m.material?.dispose();
  });
  group.clear();
}
export const geo = (lat: number, lon: number) =>
  new T.Vector3(
    Math.cos((lat * Math.PI) / 180) * Math.cos((lon * Math.PI) / 180),
    Math.sin((lat * Math.PI) / 180),
    -Math.cos((lat * Math.PI) / 180) * Math.sin((lon * Math.PI) / 180),
  );
export const ll = (p: T.Vector3) => ({
  center_lat: (Math.atan2(p.y, Math.hypot(p.x, p.z)) * 180) / Math.PI,
  center_lon: (Math.atan2(-p.z, p.x) * 180) / Math.PI,
});
export const noise = `
float hash(vec3 p){
 p=fract(p*vec3(.1031,.11369,.13787));p+=dot(p,p.yzx+19.19);
 return fract((p.x+p.y)*p.z);
}
float noise3(vec3 p){
 vec3 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 vec2 k=vec2(1.,0.);
 return mix(mix(mix(hash(a),hash(a+k.xyy),f.x),mix(hash(a+k.yxy),hash(a+k.xxy),f.x),f.y),
 mix(mix(hash(a+k.yyx),hash(a+k.yyx+k.xyy),f.x),mix(hash(a+k.yxx),hash(a+1.),f.x),f.y),f.z);
}
float fb(vec3 p){float h=0.,a=.53;for(int i=0;i<5;i++){h+=a*noise3(p);p=p.yzx*2.08+5.23;a*=.5;}return h;}
vec3 palette(float n){return .51+.33*cos(6.28318*(vec3(.03,.34,.64)+n));}
`;
