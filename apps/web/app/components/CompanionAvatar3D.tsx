'use client';

import './companion-avatar-3d.css';

type Props = {
  name: string;
  outfit: string;
  outfitColor: string;
  outfitPattern: string;
  hair: string;
  eyeColor: string;
  expression: string;
  accessory: string;
  shoes: string;
  bodyShape: string;
  bodyColor: string;
  motion: string;
};

export default function CompanionAvatar3D({
  name, outfit, outfitColor, outfitPattern, hair, eyeColor,
  expression, accessory, shoes, bodyShape, bodyColor, motion,
}: Props) {
  return (
    <div
      className="avatar3d-scene"
      role="img"
      aria-label={`3D-style animated character preview of ${name || 'your companion'}`}
    >
      <div
        className="avatar3d-character"
        data-outfit={outfit}
        data-pattern={outfitPattern}
        data-hair={hair}
        data-expression={expression}
        data-accessory={accessory}
        data-shoes={shoes}
        data-body={bodyShape}
        data-motion={motion}
        style={{
          '--avatar-body': bodyColor,
          '--avatar-outfit': outfitColor,
          '--avatar-eyes': eyeColor,
        } as React.CSSProperties}
      >
        <div className="avatar3d-shadow" />
        <div className="avatar3d-leg avatar3d-leg-left"><span /></div>
        <div className="avatar3d-leg avatar3d-leg-right"><span /></div>
        <div className="avatar3d-arm avatar3d-arm-left"><i /></div>
        <div className="avatar3d-arm avatar3d-arm-right"><i /></div>
        <div className="avatar3d-torso">
          <span className="avatar3d-shirt-seam" />
          <span className="avatar3d-shirt-detail" />
        </div>
        <div className="avatar3d-neck" />
        <div className="avatar3d-head">
          <div className="avatar3d-ear avatar3d-ear-left" />
          <div className="avatar3d-ear avatar3d-ear-right" />
          <div className="avatar3d-hair" />
          <div className="avatar3d-face">
            <span className="avatar3d-eye avatar3d-eye-left" />
            <span className="avatar3d-eye avatar3d-eye-right" />
            <span className="avatar3d-mouth" />
            <span className="avatar3d-cheek avatar3d-cheek-left" />
            <span className="avatar3d-cheek avatar3d-cheek-right" />
          </div>
          <div className="avatar3d-accessory" />
        </div>
        <span className="avatar3d-spark avatar3d-spark-one">✦</span>
        <span className="avatar3d-spark avatar3d-spark-two">✧</span>
      </div>
      <span className="avatar3d-floor" aria-hidden="true" />
    </div>
  );
}
