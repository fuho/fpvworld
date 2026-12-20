// Final display samples before vertical exaggeration, water and lighting.
// v[15] is bedrock + sediment + humus. Avoid counting the frame boundary.
export function roughness(data: Float32Array, w: number, h: number, width: number, height: number) {
  const dx = width / w, dy = height / h;
  const grades: number[] = [], residuals: number[] = [];
  let peaks = 0, steep = 0, heightSum = 0, max = 0, wet = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = (y * w + x) * 16;
      const z = data[k + 15];
      if (data[k + 3] >= 0.05 || z <= 0) { wet++; continue; }
      const l = data[k - 16 + 15], r = data[k + 16 + 15];
      const u = data[k - w * 16 + 15], d = data[k + w * 16 + 15];
      const grade = 100 * Math.max(Math.abs(z-l)/dx, Math.abs(z-r)/dx, Math.abs(z-u)/dy, Math.abs(z-d)/dy);
      grades.push(grade);
      if (grade > 50) steep++;
      const delta = Math.abs(z - (l+r+u+d)/4);
      residuals.push(delta);
      heightSum += delta;
      max = Math.max(max,delta);
      if (z > Math.max(l,r,u,d,data[k-16*w-1],data[k-16*w+31],data[k+16*w-1],data[k+16*w+31])) peaks++;
    }
  }
  grades.sort((a,b)=>a-b);
  residuals.sort((a,b)=>a-b);
  const count = grades.length;
  const quantile = (a:number[],p:number) => a[Math.floor((count-1)*p)] ?? null;
  return { w,h,dx,dy,count,wet,peaks,peakRate:count?10000*peaks/count:null,
    grade95:quantile(grades,0.95),grade99:quantile(grades,0.99),
    steep:count?100*steep/count:null,mean:count?heightSum/count:null,
    bump95:quantile(residuals,0.95),bump99:quantile(residuals,0.99),max:count?max:null };
}
