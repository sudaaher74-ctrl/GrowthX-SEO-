"use client";

import { useState } from "react";
import { CircleCheck, CircleAlert, Coffee, Search } from "lucide-react";

function CoffeeHills() {
  return (
    <svg
      viewBox="0 0 600 520"
      preserveAspectRatio="xMidYMid slice"
      className="coffee-hills"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="morning" x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".66" stopColor="var(--horizon)" />
        </linearGradient>
        <pattern
          id="fields"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(34)"
        >
          <path
            d="M0 0V7"
            stroke="var(--cream)"
            strokeOpacity=".42"
            strokeWidth="2"
          />
        </pattern>
        <path id="ridge" d="M-12 313Q55 285 166 363T615 455V530H-12Z" />
        <path id="slope" d="M608 318 Q535 333 478 393 T190 520 H608Z" />
        <g id="pine">
          <path
            d="M0 0V-48M-8 -8L0 -40L8 -8Z"
            stroke="currentColor"
            fill="currentColor"
            strokeWidth="2"
          />
        </g>
      </defs>
      <rect width="600" height="520" fill="url(#morning)" />
      <circle cx="469" cy="113" r="65" fill="var(--sun)" />
      <g fill="none" stroke="var(--pine)" strokeWidth="2" strokeLinecap="round">
        <path d="M111 96q8 -1 13 6q3 -8 12 -10M145 77q6 0 10 5q2 -6 9 -7M173 108q5 -2 10 3q3 -6 8 -7" />
      </g>
      <path
        d="M-5 178L87 137L121 145L190 119L357 213L425 185L511 147L611 123V520H-5Z"
        fill="var(--far)"
      />
      <path
        d="M-5 153Q76 162 164 223T342 269L449 215L610 168V520H-5Z"
        fill="var(--mid)"
      />
      <path
        d="M-5 225C122 236 120 389 318 321S503 194 612 207V520H-5Z"
        fill="var(--near)"
      />
      <g color="var(--forest)">
        {[15, 39, 58, 79, 490, 516, 553, 570, 590].map((x, i) => (
          <use
            href="#pine"
            key={x}
            transform={`translate(${x} ${x > 300 ? 325 - (x - 490) * 0.5 : 282 + x * 0.7}) scale(${0.7 + (i % 3) * 0.35})`}
          />
        ))}
      </g>
      <path
        d="M-5 259C102 291 145 379 296 357S472 280 610 252V520H-5Z"
        fill="var(--forest)"
      />
      <use href="#ridge" fill="var(--near)" />
      <use href="#ridge" fill="url(#fields)" />
      <use href="#slope" fill="var(--pine)" />
      <g fill="none" stroke="var(--sky)" strokeOpacity=".46" strokeWidth="1.3">
        {Array.from({ length: 18 }, (_, i) => (
          <path
            key={i}
            d={`M615 ${329 + i * 7}Q${533 + i * 4} ${337 + i * 6} ${484 + i * 6} ${396 + i * 5} T${180 + i * 19} 537`}
          />
        ))}
      </g>
      <path d="M-5 397Q92 380 221 452T552 540H-5Z" fill="var(--pine)" />
    </svg>
  );
}

export function SearchExample() {
  const [after, setAfter] = useState(true);
  return (
    <section className="coffee-scene" aria-label="Example search result">
      <CoffeeHills />
      <div className="scene-bar">
        <span>Search preview</span>
        <div role="group" aria-label="Compare page titles">
          <button aria-pressed={!after} onClick={() => setAfter(false)}>
            Before
          </button>
          <button aria-pressed={after} onClick={() => setAfter(true)}>
            After
          </button>
        </div>
      </div>
      <div className="result-sheet" aria-live="polite">
        <div className="sample-query">
          <Search size={17} />
          fresh roasted coffee beans
        </div>
        <div className="sample-shop">
          <Coffee size={32} />
          <div>
            Example Coffee<small>example.com › collections › coffee</small>
          </div>
        </div>
        <h2>
          {after
            ? "Freshly Roasted Coffee Beans | Example Coffee"
            : "Collection 01 | Example Coffee"}
        </h2>
        <p>
          Explore single-origin coffees and seasonal blends, roasted in small
          batches and shipped to your door.
        </p>
      </div>
      <div className="scene-note" aria-live="polite">
        {after ? <CircleCheck /> : <CircleAlert />}
        <div>
          <strong>
            {after ? "Title matches the search" : "Vague page title"}
          </strong>
          <span>
            {after
              ? "The title now names the product."
              : "Buyers can’t tell what you sell."}
          </span>
        </div>
      </div>
      <small className="scene-caption">Illustrative example</small>
    </section>
  );
}
