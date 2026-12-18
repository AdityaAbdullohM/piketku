import Image from "next/image";

export function BrandMark({ large = false, className = "" }: { large?: boolean; className?: string }) {
  const size = large ? 56 : 36;
  const classes = ["brand-mark-image", large ? "large" : "", className].filter(Boolean).join(" ");

  return <Image src="/piketku-icon.png" alt="" width={size} height={size} className={classes} />;
}

export function BrandWordmark() {
  return <Image src="/piketku-logo.png" alt="PiketKu" width={671} height={182} className="brand-wordmark" />;
}
