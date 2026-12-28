// The exported field tunics were cut by deleting triangles. Cover the
// stepped opening with a rolled collar and, on service dress, a continuous
// shirt, tie and lapels. Dimensions are mm measured down from the eyes.
import { BufferAttribute, ShapeUtils, Vector2, BufferGeometry, Float32BufferAttribute, MathUtils, Uint16BufferAttribute } from 'three';

const { sin, cos, abs, PI, max, min } = Math;
const { smoothstep: step } = MathUtils;

function anchors(g, eyes) {
  const { position: p, skinIndex: b, skinWeight: w, _mask: mask } = g.attributes;
  const scores = Array.from({length: 6}, () => new Map());
  for (let i = 0; i < p.count; ++i) {
    const x = 1000 * p.getX(i), z = 1000 * p.getZ(i), d = 1000 * (eyes - p.getY(i));
    const width = abs(x), skin = mask.getX(i) > .5;
    let row;
    if (skin && d > 108 && d < 185 && width < 75 && z < 86) row = 0;
    else if (!skin && d > 130 && d < 235 && width > 67 && width < 132) row = x > 0 ? 2 : 3;
    else if (skin && d < 47 && width < 70) row = 1;
    else if (!skin && d > 270 && d < 392 && width < 82) row = 4;
    else if (!skin && d > 390 && d < 512 && width < 70) row = 5;
    else continue;
    const pool = scores[row];
    for (let k = 0; k < 4; k++) {
      const index = b.getComponent(i,k);
      pool.set(index, (pool.get(index) || 0) + w.getComponent(i,k));
    }
  }
  const pick = (index, ...exclude) => [...scores[index]].sort((a,b) => b[1]-a[1]).find(([i]) => !exclude.includes(i))?.[0];
  const head = pick(1), back = pick(4), neck = pick(0, head, back);
  const arm = [2,3].map(i => pick(i, head, back, neck));
  const waist = pick(5,back);
  if ([head,neck,back,waist,...arm].some(i => i === undefined)) return;
  return (x,d,indices,weights) => {
    const throat = .61 * (1-step(d,108,233)), jaw = .28 * (1-step(d,76,140));
    const seam = .42 * step(abs(x),40,140) * step(d,101,155) * (1-step(d,208,315));
    const belt = .54 * step(d,350,487);
    indices.push(back, neck, head, belt ? waist : arm[+(x < 0)]);
    weights.push(max(0, 1 - throat - jaw - seam - belt), throat, jaw, seam + belt);
  };
}

// Recess only the private, close-up copy. The anchors on the lower chest
// follow the original cloth while the collar bends with the neck.
function foldUnder(g, eyes, field) {
  const { position: p, _mask: mask } = g.attributes;
  for (let i=0; i<p.count; i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const a=abs(x)*1000, d=(eyes-y)*1666/eyes;
    if (a>170 || d<65 || d>(field?245:523)) continue;
    const flap=mask.getY(i)>.5 ? (1-step(a,field?138:87,field?165:142))*(1-step(d,148,field?207:219)) : 0;
    const width=152-94*step(d,194,421);
    const chest=field?0:step(z,.02,.055)*(1-step(a,width-26,width+6))*step(d,132,182)*(1-step(d,442,520));
    const throat=mask.getX(i)>.5 ? step(d,124,150)*(1-step(d,175,210))*(1-step(a,95,131)) : 0;
    p.setXYZ(i,x*(1-.39*flap-.12*throat),y-.026*flap,z-(z-.017)*(.57*flap+.16*throat)-.023*chest);
  }
}

export function dressCollar(body, eyes, id='') {
  const field = id.startsWith('sentry_v'), british = id === 'colonel_bust', tram = id === 'civ_tram_driver';
  if (!field && !british && !tram && id !== 'spy_disguise' && !id.startsWith('officer_v')) return;
  const bind = anchors(body, eyes);
  if (!bind) return;
  const position=[], color=[], bones=[], weights=[], uv=[], tri=[];
  const scale = eyes/1.666;
  const coat = field ? [.058,.073,.053] : british ? [.196,.149,.089] : tram ? [.019,.029,.060] : [.087,.117,.112];
  const shirt = british ? [.42,.35,.235] : tram ? [.54,.468,.345] : [.41,.40,.345];
  const tie = british ? [.066,.055,.035] : [.018,.021,.029];
  function point(x,d,z,hue,ao,u,v) {
    bind(x,d,bones,weights);
    position.push(.001*x, eyes-.001*d*scale,.001*z);
    color.push(hue[0]*ao,hue[1]*ao,hue[2]*ao);
    uv.push(u,v);
  }
  function grid(rows,cols,write,flip=false) {
    const stride=cols+1;
    for (let j=0; j<rows; j++) {
      for (let i=0; i<=cols; i++) {
        const a=position.length/3;
        write(j,i/cols);
        if (i && j) {
          if (flip) tri.push(a-stride-1,a-stride,a-1,a-stride,a,a-1);
          else tri.push(a-stride-1,a-1,a-stride,a-stride,a-1,a);
        }
      }
    }
  }

  // Smoothly roll the cloth over a dark inner stand. The points either
  // side of the throat are longer than the back.
  const roll=[[-30,-22,.46],[-15,-7,.56],[-5,-4,.59],[0,0,.8],[2,4,.98],
    [5,6,1],[11,7,.95],[22,9,.99],[28,10,1],[31,8,.95],[32,3,.47],
    [36,1,.61],[44,2,.88],[54,0,.82],[71,-10,.64],[85,-28,.43]];
  const cuts=48;
  grid(roll.length,cuts,(j,u)=>{
    const [row,lift,ao]=roll[j], angle=(u-.5)*2*PI;
    const c=cos(angle),s=sin(angle),front=max(c,0);
    const tip=(1-step(abs(abs(angle)-.63),0,.54))*step(row,2,29)*(1-step(row,32,70));
    const d=(field?97:105)+29*front+3*s*s+row+tip*(field?33:19)+1.4*sin(angle*3);
    const flare=step(row,0,77);
    const radius=lift+1.2*cos(7*angle+row*.09)+tip*5;
    const x=s*((field?83:67)+radius+flare*(field?68:56));
    const z=17+c*((field?79:68)+radius+flare*(field ? 22 : 10));
    point(x,d,z,field?coat:shirt,ao,u,row);
  });
  if (!field) {
    // From the collar over the breast and under the flap pockets.
    const front=[[143,83],[160,87],[176,91],[189,92],[210,96],[228,104],[250,116],
      [267,124],[283,132],[302,140],[327,148],[349,153],[371,155],[403,158],[431,160],[477,162],[505,158]];
    function chest(d,x) {
      let i=1;
      while (i<front.length-1 && front[i][0]<d) ++i;
      const [y0,z0]=front[i-1], [y1,z1]=front[i];
      const breast=step(d,194,288);
      return z0+(z1-z0)*(d-y0)/(y1-y0) + .0024*x*x*(breast-.88) - .000000055*x*x*x*x
        + (british ? -7 : id==='spy_disguise' ? 2 : tram ? -5 : -3)*breast;
    }
    grid(12,10,(j,u)=>{
      const d=152+17*j, x=(u-.5)*149;
      point(x,d,chest(d,x)+.6*cos(.12*x+.035*d),shirt,.81+.15*sin(PI*u),x/452,d);
    });
    const knot=[[131,9,3,102],[135,15,10,103],[140,17,13,104],[145,17,13,104],
      [154,13,11,105],[160,10,7,105],[164,10,4,104],[169,12,4,104],[182,14,4,104],
      [197,16,4,105],[215,17,4],[237,18,4],[260,19,4],[285,20,4],[307,21,3],[334,20,2],[351,18,1]];
    grid(knot.length,16,(j,u)=>{
      const [d,r,h,center]=knot[j],a=(u-.5)*2*PI,x=sin(a)*r;
      const z=(center ?? chest(d,x)+4.5-10*step(d,307,351))+cos(a)*h;
      const valley=(1-step(abs(x),0,6))*step(d,145,164)*(1-step(d,169,204));
      point(x,d,z-2.6*valley,tie,.83+.15*cos(a),u*.21,d);
    });
    const lapel=[[139,57,78],[153,54,103],[173,51,125],[196,47,134],[221,43,139],
      [229,42,138],[235,41,116],[240,40,118],[243,39,134],[263,35,122],[282,30,107],
      [300,23,98],[313,16,90],[325,8,81],[337,-1,73],[358,-4,65],[382,-4,57],
      [408,-4,50],[434,-4,45],[460,-4,43],[482,-4,40],[497,-4,36]];
    const fold=[[-.02,-4,.51],[0,2,.75],[.038,5,1],[.082,5,.94],[.15,4,.88],[.45,2,.94],[.73,2,.93],[.91,2,.8],[1,0,.65],[1.02,-7,.5]];
    for (const side of [-1,1]) grid(lapel.length,fold.length-1,(j,u)=>{
      const [d,inner,outer]=lapel[j];
      const [f,relief,shade]=fold[Math.round(u*(fold.length-1))];
      const x=side*(inner+(outer-inner)*f);
      const lap=1-step(d,342,398);
      const z=chest(d,x)+11+relief+2*sin(PI*u)+2*lap+(side<0?3:0)*step(d,300,345)
        - (1-step(d,139,180))*21 - 23*step(d,462,497);
      point(x,d,z,coat,shade,d/452,(outer-inner)*f);
    },side<0);

    // Sew the brass buttons through the outside leaf with the same
    // skin weights as the placket. A turned lip casts its own dark rim.
    if (tram || british) {
      const brass=[.42,.265,.107];
      const rim=[[11,-7,.31],[10.6,.4,.55],[9.4,2.5,1],[7.6,3,.86],[0,4,.99]];
      for (const level of [360,441]) grid(rim.length,14,(j,u)=>{
        const [radius,height,ao]=rim[j],a=2*PI*u;
        const x=-9+radius*cos(a),d=level+radius*sin(a);
        const z=chest(d,x)+17+2*(1-step(d,342,398))+height;
        // The negative UV range beyond the inner stand marks hardware.
        point(x,d,z,brass,ao,x/452,-120+d-level);
      });
    }
  }

  const g=new BufferGeometry();
  for (const [name,array,n] of [['position',position,3],['uv',uv,2],['color',color,3],['skinWeight',weights,4]])
    g.setAttribute(name,new Float32BufferAttribute(array,n));
  g.setAttribute('skinIndex',new Uint16BufferAttribute(bones,4));
  g.setIndex(tri);
  g.computeVertexNormals();
  const n=g.attributes.normal;
  for (let i=0; i<roll.length*(cuts+1); i+=cuts+1) {
    const x=n.getX(i)+n.getX(i+cuts), y=n.getY(i)+n.getY(i+cuts), z=n.getZ(i)+n.getZ(i+cuts);
    const len=Math.hypot(x,y,z) || 1;
    for (const k of [i,i+cuts]) n.setXYZ(k,x/len,y/len,z/len);
  }
  foldUnder(body,eyes,field);
  if (british || id==='spy_disguise') closeThroat(body,eyes,british);
  return g;
}

// On two exports the shirt cut also removed skin below the mandible.
// Recover the boundaries only inside the throat, welding split UVs at
// 0.1 mm. Internal edges occur twice, cut edges just once. The Colonel
// has three closed holes, the Spy two long lips of one open strip.
function closeThroat(g, eyes, british) {
  const { position:p, _mask:mask }=g.attributes, index=g.index.array;
  const near=i=>abs(p.getX(i))<.083 && abs(eyes-p.getY(i)-.133)<.034 && p.getZ(i)>.03;
  const key=i=>Math.round(p.getX(i)*10000)
    +2048*(Math.round((eyes-p.getY(i))*10000)+2048*Math.round(p.getZ(i)*10000));
  const edges=new Map();
  function edge(a,b) {
    const f=key(a),t=key(b);
    if (f===t) return;
    const tag=min(f,t)+','+max(f,t);
    if (!edges.delete(tag)) edges.set(tag,[a,b]);
  }
  for (let j=0; j<index.length; j+=3) {
    const a=index[j],b=index[j+1],c=index[j+2];
    if (mask.getX(a)<.5 || mask.getX(b)<.5 || mask.getX(c)<.5) continue;
    if (near(a)&&near(b)) edge(a,b);
    if (near(b)&&near(c)) edge(b,c);
    if (near(c)&&near(a)) edge(c,a);
  }
  const next=new Map(),end=new Set(),paths=[],made=[];
  for (const [a,b] of edges.values()) {
    next.set(key(a),b);
    end.add(key(b));
  }
  function close(path) {
    // Project onto a plane midway between the chin and the neck.
    const pts=path.map(i=>new Vector2(p.getX(i),p.getZ(i)+p.getY(i)));
    for (const [a,b,c] of ShapeUtils.triangulateShape(pts,[])) made.push(path[a],path[b],path[c]);
  }
  function trace(i) {
    const path=[];
    while (next.has(key(i))) {
      path.push(i);
      const j=next.get(key(i));
      next.delete(key(i));
      i=j;
    }
    if (path.length<5) return;
    if (key(path[0])===key(i)) close(path);
    else paths.push([...path,i]);
  }
  for (const [a] of edges.values()) if (!end.has(key(a))) trace(a);
  for (const [a] of edges.values()) trace(a);
  if (paths.length===2 && paths.every(a=>a.length>48)) close(paths.flat());
  if (!made.length) return;

  // The jaw and throat have separate UV islands in the original atlas.
  // Copy the exact bone weights, expression offsets and normals, giving
  // the new triangles their own continuous strip in the chin swatch.
  const ids=[...new Set(made)], start=p.count;
  const dst=new Map(ids.map((i,n)=>[i,start+n]));
  for (const [name,attr] of Object.entries(g.attributes)) {
    const size=attr.itemSize, array=new attr.array.constructor((start+ids.length)*size);
    array.set(attr.array);
    const copy=new BufferAttribute(array,size,attr.normalized);
    for (let n=0; n<ids.length; n++) copy.copyAt(start+n,attr,ids[n]);
    g.setAttribute(name,copy);
  }
  for (let n=0; n<ids.length; n++) {
    const i=ids[n], x=p.getX(i), down=eyes-p.getY(i), z=p.getZ(i);
    const v=british ? .726 : .752;
    const u=british ? .264+.102*(.137-z+down-.117) : .223+.038*(.143-z+.4*(down-.10));
    g.attributes.uv.setXY(start+n,u,v-x*.82);
  }
  const indices=new index.constructor(index.length+made.length);
  indices.set(index);
  for (let j=0; j<made.length; j++) indices[index.length+j]=dst.get(made[j]);
  g.setIndex(new BufferAttribute(indices,1));
}
