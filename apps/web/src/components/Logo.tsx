/**
 * @file AutoLemon logo (mark + wordmark) from the owner's interface template, as inline SVG so it
 * inherits no external asset and prints crisply. Owning module: web.
 * @module web/components
 */

/** Logo for the dark sidebar: lemon mark, white AUTOLEMON wordmark and the level (e.g. "ERP · ARMAZÉM") in monospace. */
export function Logo({ label = 'ERP · ARMAZÉM' }: { label?: string }) {
  return (
    <div>
      <svg width="112" height="75" viewBox="0 0 200 134" role="img" aria-label="AutoLemon">
        <g transform="translate(0 0) scale(0.35714285714285715)" fill="var(--color-lemon)">
          <path
            d="M0 62L66 0H73V108L9 147L0 141Z M85 0H92L158 62V141L149 147L85 108Z M11 158L79 118L147 158V163L89 224H69L11 163Z"
            fillRule="evenodd"
          />
        </g>
        <g transform="translate(2 116) scale(0.16923076923076924)" fill="#FFFFFF">
          <g transform="translate(0 0) scale(1)">
            <g transform="translate(-671.0 0)">
              <path
                fillRule="evenodd"
                d="M730,2 716,23 715,27 711,31 710,35 706,39 705,43 701,47 697,56 691,63 687,72 683,76 681,82 675,89 671,98 696,98 707,80 778,80 780,81 789,98 814,98 811,90 809,89 808,85 806,84 805,80 803,79 802,75 800,74 799,70 792,61 791,57 789,56 788,52 781,43 780,39 768,22 757,2ZM742,23 744,23 747,27 748,31 752,35 767,61 719,61Z"
              />
            </g>
          </g>
          <g transform="translate(153.0 0) scale(1)">
            <path fillRule="evenodd" d="M0 0H20V71L27 78H86L93 71V0H113V80L95 98H18L0 80Z" />
          </g>
          <g transform="translate(276.0 0) scale(1)">
            <path fillRule="evenodd" d="M0 0H120L102 20H68V98H48V20H0Z" />
          </g>
          <g transform="translate(406.0 0) scale(1)">
            <g transform="translate(-407.0 0)">
              <path
                fillRule="evenodd"
                d="M421,1 412,11 407,14 407,85 413,89 421,98 515,98 529,84 529,15 515,1ZM429,23 506,23 506,76 429,76Z"
              />
            </g>
          </g>
          <g transform="translate(538.0 0) scale(1)">
            <g transform="translate(-1.0 0)">
              <path fillRule="evenodd" d="M1,2 2,98 94,98 109,83 109,76 24,76 24,2Z" />
            </g>
          </g>
          <g transform="translate(656.0 0) scale(1)">
            <g transform="translate(-124.0 0)">
              <path
                fillRule="evenodd"
                d="M139,1 124,16 124,21 217,21 235,3 235,1ZM124,39 124,59 190,59 204,44 204,39ZM124,77 125,98 220,98 235,83 235,77Z"
              />
            </g>
          </g>
          <g transform="translate(777.0 0) scale(1)">
            <g transform="translate(-251.0 0)">
              <path
                fillRule="evenodd"
                d="M251,2 252,98 274,97 274,39 276,39 319,81 321,81 328,73 330,73 347,55 349,55 362,41 364,41 364,39 366,39 366,97 389,98 389,2 371,2 321,51 315,47 269,2Z"
              />
            </g>
          </g>
          <g transform="translate(925.0 0) scale(1)">
            <g transform="translate(-407.0 0)">
              <path
                fillRule="evenodd"
                d="M421,1 412,11 407,14 407,85 413,89 421,98 515,98 529,84 529,15 515,1ZM429,23 506,23 506,76 429,76Z"
              />
            </g>
          </g>
          <g transform="translate(1057.0 0) scale(1)">
            <g transform="translate(-546.0 0)">
              <path
                fillRule="evenodd"
                d="M546,2 547,98 569,98 569,34 571,34 584,48 586,48 637,98 659,98 659,2 637,2 637,65 635,65 624,53 622,53 570,2Z"
              />
            </g>
          </g>
        </g>
      </svg>
      <span className="mt-1.5 block font-mono text-[11px] tracking-wide text-lemon">{label}</span>
    </div>
  );
}
