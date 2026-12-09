import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

const portraits = [
  {
    src: "/images/tadele-portrait-1.jpg?v=20261209",
    alt: "Tadele standing beside an academic display",
    width: 580,
    height: 1280
  },
  {
    src: "/images/tadele-portrait-2.jpg?v=20261209",
    alt: "Tadele standing in a blue hallway",
    width: 768,
    height: 1105
  },
  {
    src: "/images/tadele-portrait-3.png?v=20261209",
    alt: "Tadele in the third portrait",
    width: 768,
    height: 1365
  },
  {
    src: "/images/tadele-portrait-4.png?v=20261209",
    alt: "Tadele in the fourth portrait",
    width: 768,
    height: 768
  }
];

function HeroPortraitSlideshow() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setActiveIndex(index => (index + 1) % portraits.length);
    }, 4000);

    return () => window.clearInterval(intervalId);
  }, []);

  return (
    <div className="portrait-slideshow" aria-label="Portrait photos of Tadele" data-active-index={activeIndex}>
      {portraits.map((portrait, index) => (
        <img
          key={portrait.src}
          className={`portrait-slide${index === activeIndex ? " is-active" : ""}`}
          src={portrait.src}
          alt={portrait.alt}
          width={portrait.width}
          height={portrait.height}
          loading="eager"
          decoding="async"
          fetchPriority={index === 0 ? "high" : "auto"}
          aria-hidden={index !== activeIndex}
        />
      ))}
    </div>
  );
}

const mountNode = document.getElementById("hero-slideshow");
if (!mountNode) throw new Error("The hero slideshow mount element was not found.");

createRoot(mountNode).render(<HeroPortraitSlideshow />);
