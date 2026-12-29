// No analyser buffer or sample leaves the page. The hold is a display state only.
class DuckMeter {
  constructor() { this.last = -Infinity; this.level = 0; }
  update(samples, now) {
    let sum = 0;
    for (const v of samples) sum += v*v;
    const db = 10 * Math.log10(sum / samples.length || 1e-12);
    const actual = Math.max(0, Math.min(8, Math.ceil((db+54)/6)));
    if (actual) {
      this.last = now;
      this.level = actual;
    }
    const elapsed = (now-this.last)/1000;
    const display = this.level ? Math.max(1, this.level-Math.floor(elapsed)) : 0;
    return {actual,display,held: !actual && display===1 && elapsed>=0.2};
  }
}
if(typeof module!=='undefined') module.exports=DuckMeter;
