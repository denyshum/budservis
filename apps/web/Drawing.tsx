import type { System } from "./publicApi";
export function Drawing({ system }: { system: System }) {
  return (
    <svg className="drawing" viewBox="0 0 198 162" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1" strokeLinejoin="round">
        <path
          d="M3 130 166 48M14 151 190 63M11 72 176 155M8 99l121 61M43 53l148 74M53 15v124M146 4v119M34 29l75-25 70 32"
          opacity=".22"
          strokeDasharray="3 3"
        />
        <path d="M34 117 90 146 171 106 107 77Z" fill="currentColor" opacity=".1" />
        {system === "heating" && (
          <g transform="matrix(1 -.35 0 1 0 43)">
            <path d="M33 94H22v20h-7M150 47h15V28h14" strokeWidth="7" stroke="#71a589" />
            {Array.from({ length: 9 }, (_, i) => (
              <g key={i} transform={"translate(" + (32 + i * 13) + " 33)"}>
                <rect x="0" y="4" width="17" height="77" rx="5" fill="#8fb8a3" />
                <rect x="6" y="8" width="11" height="76" rx="5" fill="#f0f8e9" />
                <path d="M10 15v60M3 7l5 4" />
              </g>
            ))}
            <path d="M153 29h24v8h-24z" fill="#fff" />
          </g>
        )}
        {system === "ventilation" && (
          <g transform="matrix(1 -.26 0 1 0 27)">
            <path d="M44 34l-12-9v98l12 10zm0 0-12-9h110l12 9z" fill="#91b69f" />
            <rect x="44" y="34" width="110" height="99" rx="4" fill="#f5faee" />
            <circle cx="99" cy="83" r="43" fill="#d6ead9" />
            {[0, 72, 144, 216, 288].map((n) => (
              <path
                key={n}
                transform={"rotate(" + n + " 99 83)"}
                d="M99 83Q65 50 99 46Q121 48 99 83"
                fill="#83b69b"
              />
            ))}
            <circle cx="99" cy="83" r="10" fill="white" />
          </g>
        )}
        {system === "electricity" && (
          <g>
            <path d="M68 38 130 13 154 25 91 52Z" fill="#fff" />
            <path d="M68 38V119L91 132V52Z" fill="#89b7a0" />
            <g transform="matrix(1 -.42 0 1 91 52)">
              <rect width="63" height="81" fill="#eff6e6" />
              <rect x="8" y="10" width="46" height="15" fill="#96bda3" />
              {[14, 24, 34, 44].map((x) => (
                <path key={x} d={"M" + x + " 14v7"} strokeWidth="4" />
              ))}
              <path d="M34 31 19 56h12l-3 15 17-25H33Z" fill="#77aa8c" />
            </g>
            <path d="M80 115v22m-6-24v20" strokeWidth="3" />
          </g>
        )}
        {system === "water" && (
          <g>
            <path
              d="M37 122V68Q37 56 53 56H124Q153 56 153 86"
              strokeWidth="28"
              stroke="#477460"
              fill="none"
            />
            <path d="M37 122V68Q37 56 53 56H124Q153 56 153 86" strokeWidth="25" stroke="#9ac1a8" />
            <path d="M31 122V69Q31 50 54 50H126Q150 50 154 68" stroke="#eaf6eb" strokeWidth="4" />
            <path d="M72 37h34v38H72zM84 18h9v19h-9z" fill="#e7f4e4" />
            <rect x="61" y="12" width="55" height="12" rx="5" fill="#86b397" />
            <ellipse cx="88" cy="56" rx="10" ry="12" fill="#a4ceb5" />
            <path d="M21 114h32v12H21zm116-36h32v12h-32z" fill="#e7f4e4" />
            <path d="M153 96q-22 32 0 32t0-32z" fill="#a3d7cc" />
          </g>
        )}
        {system === "sewage" && (
          <g>
            <path d="M71 29v91M71 94l69-39" stroke="#3a6e54" strokeWidth="44" />
            <path d="M71 29v91M71 94l69-39" stroke="#9bc4ac" strokeWidth="41" />
            <path d="M58 40v73m14-33 60-33" stroke="#e9f5e3" strokeWidth="5" />
            {[25, 111].map((y) => (
              <g key={y} transform={"translate(71 " + y + ")"}>
                <path d="M-26 0v13a26 9 0 0 0 52 0V0" fill="#bfdac4" />
                <ellipse rx="26" ry="10" fill="#eff8ed" />
                <ellipse rx="20" ry="6" fill="#6c9c80" />
              </g>
            ))}
            <ellipse transform="rotate(-30 140 55)" cx="140" cy="55" rx="13" ry="24" fill="#eff8ed" />
            <ellipse transform="rotate(-30 140 55)" cx="140" cy="55" rx="8" ry="18" fill="#6c9c80" />
          </g>
        )}
        {system === "lift" && (
          <>
            {" "}
            <path d="m45 116 50 27 63-31-53-25z" fill="currentColor" opacity=".14" />
            <path d="M56 27 105 5l44 21-50 24z" fill="#fff" />
            <path d="M56 27v86l43 22V49z" fill="#89b7a0" />
            <path d="M99 49v86l50-24V26z" fill="#f4faee" />
            <path d="M106 132V63l37-18v69z" fill="#b0d3c0" />
            <path d="M111 129V66l32-15M127 59v62M106 63l5 3M62 31v84m30-69v84" />
            <path d="m118 46 13-6v7l-13 6z" fill="currentColor" />
            <path d="m122 49 2-4 2 2" stroke="white" />
            <path d="m102 92 3-1v7l-3 1zM68 22l34-15 34 16-34 16z" fill="#e0eee0" />
            <path d="m75 20 26 12 27-13M101 32v7M77 18v-6l24 11v7M101 23l20-9M82 14l15-7 21 10" />
            <path
              d="M20 65v31m-5-26 5-5 5 5M33 73v31m-5-5 5 5 5-5M167 60v38m-4-35 4-3 4 3m-8 32 4 3 4-3"
              opacity=".6"
            />
          </>
        )}
      </g>
    </svg>
  );
}
