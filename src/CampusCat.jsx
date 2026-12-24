import React from 'react'

const colors = {
  pass: '#ffcb42',
  rush: '#69ddff',
  love: '#ff87ae',
  code: '#59e5c1',
  shock: '#ff8a4c',
  sleep: '#c5a5ff',
}
function Star({ x, y, r = 1 }) {
  return (
    <path
      fill="#ffe064"
      strokeWidth="2.4"
      transform={'translate(' + x + ' ' + y + ') scale(' + r + ')'}
      d="M0 -12 Q2 -2 10 0 Q1 2 0 12 Q-2 2 -10 0 Q-2 -2 0 -12Z"
    />
  )
}
export default function CampusCat({ id, name }) {
  const color = colors[id]
  return (
    <svg className={'campus-cat cat-' + id} viewBox="0 0 220 205" aria-hidden="true">
      <g stroke="#191830" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        <ellipse cx="110" cy="158" rx="72" ry="10" fill="#222341" opacity=".14" stroke="none" />
        <g className="cat-body">
          {id === 'rush' && (
            <g stroke="#2977dc" strokeWidth="6">
              <path d="M13 68h41M24 86h26M9 112h41M25 131h33" />
              <path stroke="white" strokeWidth="2" d="M13 68h41M24 86h26M9 112h41M25 131h33" />
            </g>
          )}
          {id === 'sleep' && (
            <path
              d="M23 127Q11 106 48 109Q130 90 181 110Q208 112 194 147Q210 171 170 165H32Q7 164 23 127Z"
              fill="#f3eaff"
            />
          )}
          <path d="M63 119Q39 131 43 159L173 162Q180 123 149 116L145 100H69Z" fill={color} />
          <path fill="none" d="M59 115Q109 145 161 115M91 130v15M128 130v12" />
          <g className="cat-head">
            <path
              fill="#363650"
              d="M44 68Q30 16 48 20Q62 20 82 40Q107 32 135 40Q164 14 173 22Q183 32 174 68C202 103 170 129 111 129C44 130 19 103 44 68Z"
            />
            <path fill="#ff9eae" stroke="none" d="M51 58L48 33 70 45ZM148 45L169 32 166 57Z" />
            <path fill="#656685" stroke="none" d="M92 40l6 14 4-14 8 19 5-19 6 14 6-14Q106 36 92 40" />
            <path
              fill="#fff3db"
              stroke="none"
              d="M47 98Q64 76 88 86Q109 96 133 86Q161 78 173 99C153 137 65 134 47 98Z"
            />
            <g fill="#ff909a" stroke="none">
              <ellipse cx="62" cy="99" rx="11" ry="5" />
              <ellipse cx="158" cy="99" rx="11" ry="5" />
            </g>
            {[0, 1].map((n) => (
              <g key={n} transform={n ? 'translate(220 0) scale(-1 1)' : ''}>
                <path d="M46 92l-22 -6M46 102l-18 5" fill="none" strokeWidth="3" />
                {id === 'shock' ? (
                  <>
                    <circle cx="78" cy="76" r="20" fill="white" />
                    <circle cx="78" cy="76" r="5" />
                  </>
                ) : id === 'love' ? (
                  <path fill="#ff547d" strokeWidth="3" d="M77 91C33 62 77 48 77 66C91 47 113 69 77 91Z" />
                ) : id === 'pass' ? (
                  <>
                    <path d="M49 66L108 68L100 88Q64 103 55 82Z" fill="#14142d" />
                    <path d="M75 71l-9 12M86 71L75 86" stroke="#8bebff" />
                  </>
                ) : id === 'sleep' ? (
                  <path d="M62 78Q75 91 89 78" fill="none" stroke="#121329" strokeWidth="6" />
                ) : id === 'rush' ? (
                  <path d="M60 62l32 14-29 8" stroke="#fff" fill="none" strokeWidth="7" />
                ) : (
                  <>
                    <ellipse cx="77" cy="75" rx="17" ry="19" fill="#9ff4d9" />
                    <ellipse cx="80" cy="76" rx="10" ry="14" />
                    <circle cx="75" cy="69" r="4" fill="white" stroke="none" />
                  </>
                )}
              </g>
            ))}
            <path fill="#ee7a85" strokeWidth="2.5" d="M104 91Q110 88 116 91L110 96Z" />
            {id === 'shock' ? (
              <ellipse cx="110" cy="110" rx="9" ry="11" fill="#ff888a" />
            ) : id === 'sleep' ? (
              <>
                <path d="M98 104h19" />
                <path d="M115 104q0 17 7 11v-11" strokeWidth="2" fill="#96eaff" />
              </>
            ) : (
              <path d="M94 99Q109 105 126 99Q112 129 94 99Z" fill="#fa8490" strokeWidth="3" />
            )}
            {id === 'pass' && (
              <>
                <path d="M77 25v15q32-8 66 0V23" fill="#252641" />
                <path d="M55 18L110 4 165 18 110 33Z" fill="#5755c9" />
                <path d="M111 17l48 7v20" stroke="#ffd649" strokeWidth="3" />
                <path d="M159 39l-6 14h12Z" fill="#ffd649" strokeWidth="2" />
              </>
            )}
            {id === 'rush' && (
              <path d="M40 57Q108 32 178 59L177 69Q110 49 40 68Z" fill="#ff7448" strokeWidth="3" />
            )}
          </g>
          {id === 'code' && (
            <>
              <path fill="#9daed7" d="M41 117H176L164 165H53Z" />
              <path fill="none" stroke="#fff" d="M94 134l-8 6 8 6M123 134l8 6-8 6M114 131l-8 18" />
            </>
          )}
          {id === 'love' && <path d="M110 168C25 121 88 94 110 121C136 94 193 122 110 168Z" fill="#ff4c74" />}
          {id === 'pass' && (
            <g transform="rotate(-16 110 140)">
              <rect x="68" y="130" width="87" height="24" rx="8" fill="#fff3db" />
              <path fill="#ff5068" d="M104 130h15v24h-15z" />
            </g>
          )}
          {[0, 1].map((n) => (
            <g key={n} transform={n ? 'translate(220 0) scale(-1 1)' : ''}>
              <g className="paw">
                <path d="M42 146C30 120 79 116 76 145Q64 161 42 146Z" fill="#fff2da" />
                <path d="M51 148v-6M62 149v-6" strokeWidth="2" />
              </g>
            </g>
          ))}
        </g>
        <g className="cat-sparks">
          <Star x={24} y={41} />
          <Star x={194} y={119} r={0.85} />
          <Star x={195} y={62} r={0.7} />
        </g>
        {id === 'sleep' && (
          <text
            x="146"
            y="30"
            fill="#b9a2ff"
            strokeWidth="4"
            paintOrder="stroke"
            fontWeight="900"
            fontSize="29"
          >
            zZ
          </text>
        )}
        {id === 'shock' && (
          <text
            x="167"
            y="44"
            fill="#ffcc41"
            paintOrder="stroke"
            strokeWidth="6"
            fontSize="40"
            fontWeight="900"
          >
            !?
          </text>
        )}
        <g
          transform="rotate(-4 110 172)"
          fontFamily="Arial,sans-serif"
          fontWeight="1000"
          fontSize="27"
          textAnchor="middle"
          strokeLinejoin="round"
        >
          <text x="110" y="184" stroke="white" strokeWidth="16">
            {name}
          </text>
          <text x="110" y="184" fill={color} strokeWidth="9" paintOrder="stroke">
            {name}
          </text>
        </g>
      </g>
    </svg>
  )
}
