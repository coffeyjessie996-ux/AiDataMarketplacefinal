'use client';

import { useEffect, useRef, useState } from 'react';
import './companion-avatar-3d.css';

type Props = {
  name: string; outfit: string; outfitColor: string; outfitPattern: string;
  hair: string; eyeColor: string; expression: string; accessory: string;
  shoes: string; bodyShape: string; bodyColor: string; motion: string;
};

type Mat = Float32Array;
const identity = (): Mat => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
function multiply(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c=0;c<4;c++) for (let r=0;r<4;r++) o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
  return o;
}
const translate=(x:number,y:number,z:number):Mat=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);
const scale=(x:number,y:number,z:number):Mat=>new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);
function rotateX(a:number):Mat{const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function rotateY(a:number):Mat{const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function rotateZ(a:number):Mat{const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]);}
function perspective(fov:number,aspect:number,near:number,far:number):Mat{
  const f=1/Math.tan(fov/2),nf=1/(near-far);
  return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);
}
function color(hex:string):[number,number,number]{
  const safe=/^#[0-9a-f]{6}$/i.test(hex)?hex:'#70cfe0';
  return [parseInt(safe.slice(1,3),16)/255,parseInt(safe.slice(3,5),16)/255,parseInt(safe.slice(5,7),16)/255];
}
function sphereMesh(lat=18,lon=24){
  const vertices:number[]=[],indices:number[]=[];
  for(let y=0;y<=lat;y++){const v=y/lat,phi=v*Math.PI;for(let x=0;x<=lon;x++){const u=x/lon,theta=u*Math.PI*2,nx=-Math.cos(theta)*Math.sin(phi),ny=Math.cos(phi),nz=Math.sin(theta)*Math.sin(phi);vertices.push(nx,ny,nz,nx,ny,nz);}}
  for(let y=0;y<lat;y++)for(let x=0;x<lon;x++){const a=y*(lon+1)+x,b=a+lon+1;indices.push(a,b,a+1,b,b+1,a+1);}
  return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}
function shader(gl:WebGLRenderingContext,type:number,source:string){
  const s=gl.createShader(type);if(!s)throw new Error('Unable to create 3D shader');gl.shaderSource(s,source);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(s)||'Shader compilation failed';gl.deleteShader(s);throw new Error(message);}return s;
}
function makeProgram(gl:WebGLRenderingContext){
  const vertex=shader(gl,gl.VERTEX_SHADER,`attribute vec3 aPosition;attribute vec3 aNormal;uniform mat4 uProjection;uniform mat4 uView;uniform mat4 uModel;varying float vLight;void main(){vec3 n=normalize(mat3(uModel)*aNormal);vec3 light=normalize(vec3(-0.45,0.75,0.9));vLight=0.42+0.68*max(dot(n,light),0.0);gl_Position=uProjection*uView*uModel*vec4(aPosition,1.0);}`);
  const fragment=shader(gl,gl.FRAGMENT_SHADER,`precision mediump float;uniform vec3 uColor;varying float vLight;void main(){gl_FragColor=vec4(uColor*vLight,1.0);}`);
  const p=gl.createProgram();if(!p)throw new Error('Unable to create 3D renderer');gl.attachShader(p,vertex);gl.attachShader(p,fragment);gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)||'3D renderer link failed');
  gl.deleteShader(vertex);gl.deleteShader(fragment);return p;
}

export default function CompanionAvatar3D(props:Props){
  const canvasRef=useRef<HTMLCanvasElement|null>(null);
  const [unsupported,setUnsupported]=useState(false);
  const [dragging,setDragging]=useState(false);
  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const gl=canvas.getContext('webgl',{alpha:true,antialias:true,powerPreference:'low-power'});
    if(!gl){setUnsupported(true);return;}
    let program:WebGLProgram,vertexBuffer:WebGLBuffer,indexBuffer:WebGLBuffer;
    try{
      program=makeProgram(gl);
      const mesh=sphereMesh();
      const vb=gl.createBuffer(),ib=gl.createBuffer();if(!vb||!ib)throw new Error('3D mesh buffers unavailable');
      vertexBuffer=vb;indexBuffer=ib;
      gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
      const position=gl.getAttribLocation(program,'aPosition'),normal=gl.getAttribLocation(program,'aNormal');
      gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
      gl.enableVertexAttribArray(position);gl.enableVertexAttribArray(normal);
      gl.vertexAttribPointer(position,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
      gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
      const projectionLoc=gl.getUniformLocation(program,'uProjection'),viewLoc=gl.getUniformLocation(program,'uView'),modelLoc=gl.getUniformLocation(program,'uModel'),colorLoc=gl.getUniformLocation(program,'uColor');
      const view=translate(0,-0.05,-6.2);
      const body=color(props.bodyColor),cloth=color(props.outfitColor),eyes=color(props.eyeColor),hairColor:[number,number,number]=[0.12,0.105,0.19],shoeColor:[number,number,number]=props.shoes==='boots'?[0.35,0.22,0.13]:[0.78,0.88,0.94];
      const draw=(base:Mat,offset:[number,number,number],size:[number,number,number])=>{
        const model=multiply(base,multiply(translate(...offset),scale(...size)));
        gl.uniformMatrix4fv(modelLoc,false,model);gl.uniform3fv(colorLoc,offset[2]>0.3&&offset[1]>1.25?eyes:body);
        gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
      };
      let frame=0,raf=0,dragX=0,dragY=0,pointerDown=false,lastX=0,lastY=0;
      const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const resize=()=>{const rect=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,1.7),w=Math.max(1,Math.floor(rect.width*dpr)),h=Math.max(1,Math.floor(rect.height*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);}};
      const render=(now:number)=>{
        resize();frame=reduced?0:now/1000;
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
        const projection=perspective(38*Math.PI/180,canvas.width/Math.max(1,canvas.height),0.1,30);
        gl.uniformMatrix4fv(projectionLoc,false,projection);gl.uniformMatrix4fv(viewLoc,false,view);
        const bob=props.motion==='still'?0:props.motion==='bounce'?Math.abs(Math.sin(frame*4))*0.11:Math.sin(frame*1.8)*0.055;
        const sway=props.motion==='still'?0:props.motion==='sway'?Math.sin(frame*1.3)*0.22:Math.sin(frame*1.1)*0.055;
        const root=multiply(translate(0,bob-0.15,0),multiply(rotateY(dragX+sway),rotateX(dragY)));
        const limb=(x:number,y:number,z:number,angle:number,length:number,width:number,tint:[number,number,number])=>{
          const joint=multiply(root,multiply(translate(x,y,z),rotateZ(angle)));
          gl.uniform3fv(colorLoc,tint);gl.uniformMatrix4fv(modelLoc,false,multiply(joint,multiply(translate(0,-length*.48,0),scale(width,length*.58,width))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
          const elbow=multiply(joint,translate(0,-length*.88,0));
          gl.uniform3fv(colorLoc,body);gl.uniformMatrix4fv(modelLoc,false,multiply(elbow,multiply(translate(0,-length*.35,0),scale(width*.72,length*.4,width*.72))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
          gl.uniformMatrix4fv(modelLoc,false,multiply(elbow,multiply(translate(0,-length*.7,0),scale(width*.76,width*.76,width*.76))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        };
        const torsoSize: [number,number,number]=props.bodyShape==='slim'?[.46,.72,.3]:props.bodyShape==='round'?[.62,.68,.42]:props.bodyShape==='tall'?[.52,.82,.34]:props.outfit==='dress'||props.outfit==='robe'?[.65,.82,.34]:[.56,.7,.36];
        gl.uniform3fv(colorLoc,cloth);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,-.12,0),scale(...torsoSize))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        if(props.outfit==='jacket'||props.outfit==='suit'){gl.uniform3fv(colorLoc,[.87,.91,.94]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,.1,.34),scale(.055,.43,.025))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}
        if(props.outfitPattern==='stripes'){for(let i=-2;i<=2;i++){gl.uniform3fv(colorLoc,[.91,.98,1]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(i*.16,-.1,.335),scale(.018,.48,.014))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}}
        if(props.outfitPattern==='stars'){for(const [x,y] of [[-.25,.1],[.2,-.12],[0,-.36]] as [number,number][]){gl.uniform3fv(colorLoc,[1,.92,.66]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(x,y,.35),scale(.045,.045,.025))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}}
        limb(-.61,.42,0,-.18-sway*.8,.64,.17,cloth);limb(.61,.42,0,.18+sway*.8,.64,.17,cloth);
        const legSwing=props.motion==='still'?0:Math.sin(frame*2.2)*.07;
        limb(-.27,-.68,0,-legSwing,.58,.2,cloth);limb(.27,-.68,0,legSwing,.58,.2,cloth);
        if(props.shoes!=='barefoot'){const selectedShoe: [number,number,number]=props.shoes==='boots'?[.35,.22,.13]:props.shoes==='dress-shoes'?[.09,.13,.2]:shoeColor;for(const side of [-1,1]){gl.uniform3fv(colorLoc,selectedShoe);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(side*.28,-1.68,.08),scale(.25,.12,.42))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}}
        gl.uniform3fv(colorLoc,body);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,.66,0),scale(.16,.25,.17))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        const headScale: [number,number,number]=props.bodyShape==='round'?[.57,.58,.5]:props.bodyShape==='tall'?[.48,.64,.43]:[.52,.57,.46];
        gl.uniform3fv(colorLoc,body);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,1.36,0),scale(...headScale))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        for(const side of [-1,1]){gl.uniform3fv(colorLoc,body);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(side*.53,1.34,0),scale(.14,.18,.14))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
          gl.uniform3fv(colorLoc,eyes);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(side*.2,1.42,.43),scale(.055,props.expression==='sleepy'?.018:.075,.025))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        }
        if(props.hair!=='none'){gl.uniform3fv(colorLoc,hairColor);const hairY=props.hair==='spiky'?1.94:props.hair==='curly'?1.87:1.82,hairSize:[number,number,number]=props.hair==='long'?[.55,.66,.48]:props.hair==='bob'?[.57,.38,.5]:props.hair==='curly'?[.62,.31,.53]:props.hair==='spiky'?[.5,.28,.45]:[.53,.22,.48];gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,hairY,0),scale(...hairSize))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}
        const mouthY=props.expression==='surprised'?1.18:1.17;gl.uniform3fv(colorLoc,[.12,.25,.37]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,mouthY,.455),scale(props.expression==='surprised'?.055:.105,props.expression==='surprised'?.085:props.expression==='serious'?.012:.025,.025))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);
        if(props.accessory==='bow'){gl.uniform3fv(colorLoc,[1,.35,.62]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(.35,1.88,.05),scale(.18,.09,.09))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}
        if(props.accessory==='crown'){gl.uniform3fv(colorLoc,[1,.75,.25]);gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(0,1.99,0),scale(.31,.09,.25))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}
        if(props.accessory==='glasses'){gl.uniform3fv(colorLoc,[.08,.13,.22]);for(const side of [-1,1]){gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(side*.2,1.43,.48),scale(.12,.09,.018))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}}
        if(props.accessory==='headphones'){gl.uniform3fv(colorLoc,[.9,.62,.25]);for(const side of [-1,1]){gl.uniformMatrix4fv(modelLoc,false,multiply(root,multiply(translate(side*.55,1.35,0),scale(.1,.2,.18))));gl.drawElements(gl.TRIANGLES,18*24*6,gl.UNSIGNED_SHORT,0);}}
        raf=window.requestAnimationFrame(render);
      };
      const onDown=(e:PointerEvent)=>{pointerDown=true;lastX=e.clientX;lastY=e.clientY;setDragging(true);canvas.setPointerCapture?.(e.pointerId);};
      const onMove=(e:PointerEvent)=>{if(!pointerDown)return;dragX+=(e.clientX-lastX)*.012;dragY=Math.max(-.35,Math.min(.35,dragY+(e.clientY-lastY)*.006));lastX=e.clientX;lastY=e.clientY;};
      const onUp=()=>{pointerDown=false;setDragging(false);};
      canvas.addEventListener('pointerdown',onDown);canvas.addEventListener('pointermove',onMove);canvas.addEventListener('pointerup',onUp);canvas.addEventListener('pointercancel',onUp);
      raf=window.requestAnimationFrame(render);
      const observer=new ResizeObserver(resize);observer.observe(canvas);
      return ()=>{window.cancelAnimationFrame(raf);observer.disconnect();canvas.removeEventListener('pointerdown',onDown);canvas.removeEventListener('pointermove',onMove);canvas.removeEventListener('pointerup',onUp);canvas.removeEventListener('pointercancel',onUp);gl.deleteBuffer(vertexBuffer);gl.deleteBuffer(indexBuffer);gl.deleteProgram(program);};
    }catch(error){console.error('3D companion renderer failed',error);setUnsupported(true);return;}
  },[props.bodyColor,props.outfitColor,props.eyeColor,props.motion,props.bodyShape,props.outfit,props.outfitPattern,props.expression,props.hair,props.accessory,props.shoes]);
  return <div className="avatar3d-scene"><canvas ref={canvasRef} className="avatar3d-canvas" aria-label={`Interactive 3D animated avatar for ${props.name || 'your companion'}; drag to rotate`} role="img"/>{unsupported&&<div className="avatar3d-fallback">3D preview is unavailable in this browser. Try a browser with WebGL enabled.</div>}<div className="avatar3d-caption">{props.name || 'Your companion'} <span>{dragging?'DRAG TO ROTATE':'DRAG TO ROTATE · LIVE 3D'}</span></div></div>;
}
