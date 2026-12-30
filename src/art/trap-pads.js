// The long, nearly flat faces at the sides of the charge grip would
// fold across a tight finger arc. Precondition only these fingers when
// this grip loads. Work on the grip's private positions, in millimetres.
import { MathUtils, Vector2, Vector3, Vector4 } from 'three';

const start=14, length=61, radius=length/Math.PI, pad=1.7;

export function fitTrapPads(geometry) {
  const {position:p, normal, cloth}=geometry.attributes;
  const index=geometry.index.array, bind=cloth.array, pos=p.array;
  let skin=0;
  while (skin<p.count && !cloth.getW(skin)) skin++;
  const q=new Float32Array(3*skin), normals=new Float32Array(3*skin);
  const a=new Vector3(), b=new Vector3(), u=new Vector3(), v=new Vector3();
  const n=new Vector3(), w=new Vector3(), d=new Vector3();
  const l=new Vector3(), m=new Vector3(), r=new Vector3();

  // Evaluate the tightest arc. Keep x in the original hand coordinates.
  // The y reflection reverses the face normal as well.
  for (let i=0;i<skin;i++) {
    const z=pos[3*i+2];
    if (z< -10) continue;
    const t=MathUtils.clamp(z-start,0,length);
    const s=Math.sin(t/radius), c=Math.cos(t/radius);
    const y=-pos[3*i+1]+pad*MathUtils.smoothstep(z,start,start+14);
    a.set(pos[3*i],c*y-s*(z-t-start),s*y+c*(z-t-start)+start).toArray(q,3*i);
    b.fromBufferAttribute(normal,i).normalize();
    a.set(-b.x,c*b.y+s*b.z,s*b.y-c*b.z).toArray(normals,3*i);
  }
  function move(i,v,k) {
    q[3*i]+=v.x*k;
    q[3*i+1]+=v.y*k;
    q[3*i+2]+=v.z*k;
  }
  // Project only a lost area, a long sliver or a corner turning inside
  // out. Compare to the original bind triangle in cloth.xyz. Three small
  // sweeps account for neighbouring faces sharing a corner.
  const rate=1/(3.65+1/3.65);
  for (let pass=0;pass<3;pass++) for (let f=0;f<index.length;f+=3) {
    const i=index[f],j=index[f+1],k=index[f+2];
    if (i>=skin || j>=skin || k>=skin) continue;
    const z=(pos[3*i+2]+pos[3*j+2]+pos[3*k+2])/3;
    if (z<start-4 || z>start+length+4) continue;
    a.fromArray(bind,4*i);
    u.fromArray(bind,4*j).sub(a);
    v.fromArray(bind,4*k).sub(a);
    const E=u.lengthSq(),F=u.dot(v),G=v.lengthSq();
    const area=Math.sqrt(E*G-F*F);
    a.fromArray(q,3*i);
    u.fromArray(q,3*j).sub(a);
    v.fromArray(q,3*k).sub(a);
    w.crossVectors(u,v);
    n.fromArray(normals,3*i);
    if (b.fromArray(normals,3*j).dot(w)<n.dot(w)) n.copy(b);
    if (b.fromArray(normals,3*k).dot(w)<n.dot(w)) n.copy(b);
    const strain=rate*(G*u.lengthSq()+E*v.lengthSq()-2*F*u.dot(v))/area;
    const limit=Math.max(.36*area,.72*w.length());
    const gap=Math.max(limit,strain)-n.dot(w);
    if (gap<=0) continue;
    m.crossVectors(v,n);
    r.crossVectors(n,u);
    if (strain>limit) {
      m.addScaledVector(u,-2*G*rate/area).addScaledVector(v,2*F*rate/area);
      r.addScaledVector(v,-2*E*rate/area).addScaledVector(u,2*F*rate/area);
    }
    l.addVectors(m,r).negate();
    const step=.95*gap/Math.max(.01,l.lengthSq()+m.lengthSq()+r.lengthSq());
    move(i,l,step);
    move(j,m,step);
    move(k,r,step);
  }
  // Return the small displacements along the finger before it opens.
  for (let i=0;i<skin;i++) {
    const z=pos[3*i+2], t=MathUtils.clamp(z-start,0,length);
    if (z<0) continue;
    const s=Math.sin(t/radius), c=Math.cos(t/radius);
    d.fromArray(q,3*i);
    d.z-=start;
    const y=c*d.y+s*d.z-pad*MathUtils.smoothstep(z,start,start+14);
    const dz=c*d.z-s*d.y-(z-t-start);
    p.setXYZ(i,d.x,-y,z+dz*(t>0 && t<length ? radius/y : 1));
  }
}

// Turn both palms down above the flat steel. Roll each row of fingers
// around the forward edge at a constant arc length. Open the web of the
// thumb through the wrist, keeping the heel of the hand against the leaf.
export function trapHands(part) {
  const mat=part.gloves.material, shade=mat.onBeforeCompile;
  const controls=part.palms=new Vector3();
  part.guide=new Vector4(0,0,0,0);
  part.jaw={value:0};
  part.tuck={value:0};
  part.leaf=new Vector2();
  mat.customProgramCacheKey=()=>'carry-trap-release';
  mat.onBeforeCompile=function(shader,renderer) {
    shade.call(this,shader,renderer);
    shader.uniforms.settle={value:controls};
    shader.uniforms.jaw=part.jaw;
    shader.uniforms.tuck=part.tuck;
    shader.uniforms.leaf={value:part.leaf};
    shader.uniforms.guide={value:part.guide};
    shader.vertexShader=`uniform vec3 settle;
      uniform float jaw;
      uniform float tuck;
      uniform vec4 guide;
      uniform vec2 leaf;
      mat2 trapTurn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
      // Circular displacement per mm of arc. Use the limit for a
      // nearly straight finger to avoid subtracting very large radii.
      vec2 travel(float a) {
        return a<.002 ? vec2(.5*a,-1.) : vec2(1.-cos(a),-sin(a))/a;
      }
      vec2 uncup(vec2 p,float release) {
        float h=clamp(5.-p.y,0.,43.);
        float a=release*h/43.;
        vec2 centre=vec2(27.,5.);
        return trapTurn(a)*(p-centre+vec2(0.,h))+centre+h*travel(a);
      }
    `+shader.vertexShader
      .replace('openSky=faceDir.w;',`
        float sky=cloth.w<.08 ? .35+.5*smoothstep(.6,1.,settle.y) : 0.;
        openSky=mix(faceDir.w,.76+.24*faceDir.w,sky);
      `)
      .replace('#include <defaultnormal_vertex>',`
        float side=sign(position.x);
        float arm=dot(position-vec3(116.*side,-40.,-93.),vec3(.39*side,-.37,-.84));
        float push=max(0.,side*guide.w);
        float away=settle.z*(1.-push);
        float contact=mix(settle.y,.72,push);
        float pull=away-side*.52*away*(1.-away);
        float peel=smoothstep(.72,1.,contact);
        float snap=smoothstep(0.,.17,jaw);
        float bend=1.-smoothstep(.03,.60,contact);
        float reach=max(0.,position.z-${start}.);
        float arc=min(reach,${length}.*(1.-.5*snap));
        float twist=bend*arc/${radius};
        float relax=smoothstep(.22,.66,contact);
        // Share the opening between wrist extension and a turn
        // around the pad. Keep full reach on the guiding palm.
        float freePalm=relax*(1.-push);
        float release=.925*relax-.31*freePalm;
        float webRoll=release+.21*freePalm*clamp((position.y+20.)/58.,0.,1.);
        float heel=webRoll*clamp((5.-position.z)/43.,0.,1.);
        // Only the thumb rises above -8 mm in the source grip. Fold
        // its first 35 mm in an arc, then turn the pad as a rigid tip.
        float thumbSpan=clamp(position.y+8.,0.,35.);
        float thumbCurl=freePalm*(.28-.239*peel)*(thumbSpan/35.);
        float fan=.195*freePalm*peel*(thumbSpan/35.);
        // Keep the palm around the steel while the elbow rolls back
        // toward the shoulder, below the near edge of the frame.
        // Turn the guiding hand about the loaded leaf. Open the elbow
        // outboard as it reaches, keeping the cuff behind the fingers.
        float span=length(guide.xz);
        float stroke=push*smoothstep(35.,340.,span);
        // Bring the second hand down as the last gap closes, so
        // its index clears the edge of the returning spring.
        float hover=max(0.,-side*guide.w)*min(9.,.22*span);
        float carry=.12*stroke*(1.-smoothstep(45.,180.,arm));
        float elbow=smoothstep(-28.,45.,arm)*(.23*settle.x-.10*pull-.445*release-carry);
        float drawIn=max(0.,side*tuck);
        elbow-=.32*drawIn*smoothstep(3.,112.,arm);
        mat2 hinge=trapTurn(elbow-(.27+.34*release)*smoothstep(20.,260.,arm));
        float tail=smoothstep(65.,350.,arm);
        float inward=.31*drawIn*smoothstep(28.,155.,arm);
        mat2 steer=trapTurn(side*((.71*stroke+.31*freePalm)*(1.-.49*tail)-inward));
        // Past the web the four rows no longer share vertices.
        // Free the index first while the two outer fingers stay bent.
        // Leave a little pressure in the pads until the palm lifts.
        float row=abs(position.x);
        vec3 digit=step(vec3(82.,110.,136.),vec3(row));
        float pip=37.+dot(digit,vec3(9.,3.,-3.));
        float dip=53.+dot(digit,vec3(17.,5.,-6.));
        float flex=.21+dot(digit,vec3(-.037,-.03,-.018));
        float load=smoothstep(.48,.63,contact)*(1.-push);
        float loose=peel*(1.-push);
        float curl=load*flex*(1.+2.3*loose);
        float arc1=clamp(position.z-pip+8.,0.,16.);
        float arc2=clamp(position.z-dip+7.,0.,14.);
        float mid=curl*arc1/16., end=.49*curl*arc2/14.;
        objectNormal.xy=-objectNormal.xy;
        if (thumbCurl>0.) objectNormal.xy=trapTurn(side*thumbCurl)*objectNormal.xy;
        if (fan>0.) objectNormal.yz=trapTurn(-fan)*objectNormal.yz;
        objectNormal.yz=hinge*trapTurn(heel+twist)*trapTurn(mid+end)*objectNormal.yz;
        objectNormal.xz=steer*objectNormal.xz;
        // Work in the moving spring's frame. The guided wrist
        // can be turned almost sideways relative to this hinge.
        mat2 spring=trapTurn(-.125*jaw);
        vec2 outward=side*trapTurn(push*leaf.x)[0];
        float along=dot(objectNormal.xz,outward);
        vec2 tip=spring*vec2(along,objectNormal.y);
        objectNormal.xz+=outward*(tip.x-along);
        objectNormal.y=tip.y;
        #include <defaultnormal_vertex>`)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        if (thumbCurl>0.) {
          vec2 base=vec2(132.,-8.);
          vec2 phalanx=vec2(side*position.x,position.y)-base-vec2(0.,thumbSpan);
          transformed.xy=(base+trapTurn(thumbCurl)*phalanx-thumbSpan*travel(thumbCurl))*vec2(side,1.);
        }
        if (fan>0.) {
          // Let the thumb swing forward after lifting off the steel.
          vec2 arc=travel(fan);
          vec2 pivot=vec2(-8.,-55.);
          vec2 p=transformed.yz-pivot-vec2(thumbSpan,0.);
          transformed.yz=pivot+trapTurn(fan)*p+thumbSpan*vec2(-arc.y,arc.x);
        }
        transformed.xy=vec2(428.*side,0.)-transformed.xy;
        if (reach>0.) {
          transformed.y+=smoothstep(${start}.,${start+14}.,position.z)*${pad}*bend;
          transformed.yz=trapTurn(twist)*vec2(transformed.y,reach-arc)
            +vec2(0.,${start}.)-arc*(1.-bend)*travel(twist);
        }
        // Bend the terminal joint first. The finite-radius rolls keep
        // the pad intact as it peels off the steel and curls inward.
        if (mid>0.) {
          vec2 axis=vec2(17.,dip-7.);
          if (end>0.) transformed.yz=trapTurn(end)*(transformed.yz-axis-vec2(0.,arc2))
            +axis-arc2*travel(end);
          axis.y=pip-8.;
          transformed.yz=trapTurn(mid)*(transformed.yz-axis-vec2(0.,arc1))
            +axis-arc1*travel(mid);
        }
        if (position.z< -17.) transformed.z+=4.25*smoothstep(-12.,7.,position.y)*(1.-relax);
        vec2 wrist=uncup(vec2(40.,-93.),release);
        transformed.yz=hinge*(uncup(transformed.yz,webRoll)-wrist)+wrist;
        transformed+=vec3(side*(8.*peel-38.*pull+34.*tail),48.*peel+96.*pull+hover,-32.*peel-395.*pull-(112.+42.*release)*tail);
        // The draw along the sleeve fades out short of the shoulder.
        float cuff=smoothstep(46.,138.,-position.z);
        float sleeve=smoothstep(30.,161.,arm);
        transformed.yz-=stroke*(1.-smoothstep(135.,265.,arm))*
          (vec2(8.,28.)*cuff+vec2(33.,58.)*sleeve);
        vec2 contactAxis=vec2(side*313.,0.);
        transformed.xz=steer*(transformed.xz-contactAxis)+contactAxis;
        // A longer guide stroke lowers the elbow towards the ground
        // while the shoulder stays behind the wrist.
        // Clear the peg ring when drawing the chain end towards us.
        // Only the elbow drops, leaving the middle of the sleeve high.
        float elbowDrop=clamp(.32*guide.z,0.,184.)*smoothstep(220.,350.,arm);
        float advance=1.-(.325+.214*smoothstep(650.,910.,guide.z))*tail;
        // In palm space the outer pivot is 157 mm from the
        // bearing strip and 1.6 mm above the hand origin.
        vec2 pad=contactAxis-vec2(0.,8.5);
        float radial=dot(transformed.xz-pad,outward)-157.+push*leaf.y;
        vec2 raised=spring*vec2(radial,transformed.y-1.6);
        transformed.xz+=outward*(raised.x-radial);
        transformed.y=raised.y+1.6;
        transformed+=push*guide.xyz*vec3(advance,1.,advance);
        transformed.y-=push*elbowDrop;
      `);
  };
}
