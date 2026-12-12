// Chuyển công thức MathType (MTEF v5, trong stream "Equation Native" của
// đối tượng OLE Equation.DSMT4 / Equation.3) thành LaTeX.
//
// Logic đọc record MTEF v5 và dựng cây (stack theo record END) được port
// sang TypeScript từ mtef-go của Zhe Xiao (qua bản Python MTEF-py),
// giấy phép Apache-2.0: https://github.com/zhexiao/mtef-go
// Phần render LaTeX được viết lại/mở rộng thêm (big operator, mũi tên,
// vector, pile/matrix, embellishment...) cho hợp đề Toán THPT Việt Nam.

// ---------------------------------------------------------------------------
// Bảng ký tự Unicode -> LaTeX (mtcode của MathType thường là mã Unicode).
// ---------------------------------------------------------------------------

const CHAR_MAP: Record<number, string> = {
  0x00a0: "~",
  0x00a7: "\\S ",
  0x00ab: "\\ll ",
  0x00ac: "\\neg ",
  0x00b0: "^\\circ ",
  0x00b1: "\\pm ",
  0x00b6: "\\P ",
  0x00b7: "\\cdot ",
  0x00bb: "\\gg ",
  0x00d7: "\\times ",
  0x00f7: "\\div ",
  0x2013: "-",
  0x2014: "-",
  0x2018: "`",
  0x2019: "'",
  0x201c: "``",
  0x201d: "''",
  0x2026: "\\ldots ",
  0x2032: "'",
  0x2033: "''",
  0x2034: "'''",
  0x2035: "\\backprime ",
  0x203c: "!!",
  0x2044: "/",
  0x2070: "^0",
  0x2074: "^4",
  0x2075: "^5",
  0x2076: "^6",
  0x2077: "^7",
  0x2078: "^8",
  0x2079: "^9",
  0x207a: "^+",
  0x207b: "^-",
  0x207d: "^(",
  0x207e: "^)",
  0x207f: "^n",
  0x2080: "_0",
  0x2081: "_1",
  0x2082: "_2",
  0x2083: "_3",
  0x2084: "_4",
  0x2085: "_5",
  0x2086: "_6",
  0x2087: "_7",
  0x2088: "_8",
  0x2089: "_9",
  0x208a: "_+",
  0x208b: "_-",
  0x208d: "_(",
  0x208e: "_)",
  // Chữ Hy Lạp
  0x0391: "\\Alpha ",
  0x0392: "\\Beta ",
  0x0393: "\\Gamma ",
  0x0394: "\\Delta ",
  0x0395: "\\Epsilon ",
  0x0396: "\\Zeta ",
  0x0397: "\\Eta ",
  0x0398: "\\Theta ",
  0x0399: "\\Iota ",
  0x039a: "\\Kappa ",
  0x039b: "\\Lambda ",
  0x039c: "\\Mu ",
  0x039d: "\\Nu ",
  0x039e: "\\Xi ",
  0x039f: "\\Omicron ",
  0x03a0: "\\Pi ",
  0x03a1: "\\Rho ",
  0x03a3: "\\Sigma ",
  0x03a4: "\\Tau ",
  0x03a5: "\\Upsilon ",
  0x03a6: "\\Phi ",
  0x03a7: "\\Chi ",
  0x03a8: "\\Psi ",
  0x03a9: "\\Omega ",
  0x03b1: "\\alpha ",
  0x03b2: "\\beta ",
  0x03b3: "\\gamma ",
  0x03b4: "\\delta ",
  0x03b5: "\\epsilon ",
  0x03b6: "\\zeta ",
  0x03b7: "\\eta ",
  0x03b8: "\\theta ",
  0x03b9: "\\iota ",
  0x03ba: "\\kappa ",
  0x03bb: "\\lambda ",
  0x03bc: "\\mu ",
  0x03bd: "\\nu ",
  0x03be: "\\xi ",
  0x03bf: "\\omicron ",
  0x03c0: "\\pi ",
  0x03c1: "\\rho ",
  0x03c2: "\\varsigma ",
  0x03c3: "\\sigma ",
  0x03c4: "\\tau ",
  0x03c5: "\\upsilon ",
  0x03c6: "\\phi ",
  0x03c7: "\\chi ",
  0x03c8: "\\psi ",
  0x03c9: "\\omega ",
  0x03d1: "\\vartheta ",
  0x03d5: "\\varphi ",
  0x03d6: "\\varpi ",
  0x03f1: "\\varrho ",
  0x03f5: "\\varepsilon ",
  // Toán tử / quan hệ / tập hợp
  0x2200: "\\forall ",
  0x2201: "\\complement ",
  0x2202: "\\partial ",
  0x2203: "\\exists ",
  0x2204: "\\nexists ",
  0x2205: "\\emptyset ",
  0x2206: "\\Delta ",
  0x2207: "\\nabla ",
  0x2208: "\\in ",
  0x2209: "\\notin ",
  0x220a: "\\in ",
  0x220b: "\\ni ",
  0x220c: "\\not\\ni ",
  0x220f: "\\prod ",
  0x2210: "\\coprod ",
  0x2211: "\\sum ",
  0x2212: "-",
  0x2213: "\\mp ",
  0x2214: "\\dotplus ",
  0x2215: "/",
  0x2216: "\\setminus ",
  0x2217: "\\ast ",
  0x2218: "\\circ ",
  0x2219: "\\bullet ",
  0x221a: "\\sqrt{\\ }",
  0x221d: "\\propto ",
  0x221e: "\\infty ",
  0x221f: "\\angle ",
  0x2220: "\\angle ",
  0x2221: "\\measuredangle ",
  0x2222: "\\sphericalangle ",
  0x2223: "\\mid ",
  0x2224: "\\nmid ",
  0x2225: "\\parallel ",
  0x2226: "\\nparallel ",
  0x2227: "\\wedge ",
  0x2228: "\\vee ",
  0x2229: "\\cap ",
  0x222a: "\\cup ",
  0x222b: "\\int ",
  0x222c: "\\iint ",
  0x222d: "\\iiint ",
  0x222e: "\\oint ",
  0x222f: "\\oiint ",
  0x2230: "\\oiiint ",
  0x2234: "\\therefore ",
  0x2235: "\\because ",
  0x2236: ":",
  0x2237: "::",
  0x223c: "\\sim ",
  0x223d: "\\backsim ",
  0x2240: "\\wr ",
  0x2241: "\\not\\sim ",
  0x2242: "\\eqsim ",
  0x2243: "\\simeq ",
  0x2244: "\\not\\simeq ",
  0x2245: "\\cong ",
  0x2246: "\\approx ",
  0x2247: "\\not\\cong ",
  0x2248: "\\approx ",
  0x2249: "\\not\\approx ",
  0x224a: "\\approxeq ",
  0x224b: "\\approx ",
  0x224c: "\\approx ",
  0x224d: "\\asymp ",
  0x224e: "\\Bumpeq ",
  0x224f: "\\bumpeq ",
  0x2250: "\\doteq ",
  0x2251: "\\doteqdot ",
  0x2252: "\\fallingdotseq ",
  0x2253: "\\risingdotseq ",
  0x2254: ":=",
  0x2255: "=:",
  0x2256: "\\eqcirc ",
  0x2257: "\\circeq ",
  0x2258: "\\triangleq ",
  0x2259: "\\wedgeq ",
  0x225a: "\\veeeq ",
  0x225c: "\\triangleq ",
  0x225d: "\\eqdef ",
  0x225e: "\\measeq ",
  0x225f: "\\questeq ",
  0x2260: "\\neq ",
  0x2261: "\\equiv ",
  0x2262: "\\not\\equiv ",
  0x2263: "\\equiv ",
  0x2264: "\\leq ",
  0x2265: "\\geq ",
  0x2266: "\\leqq ",
  0x2267: "\\geqq ",
  0x2268: "\\lneqq ",
  0x2269: "\\gneqq ",
  0x226a: "\\ll ",
  0x226b: "\\gg ",
  0x226c: "\\between ",
  0x226d: "\\not\\asymp ",
  0x226e: "\\nless ",
  0x226f: "\\ngtr ",
  0x2270: "\\nleq ",
  0x2271: "\\ngeq ",
  0x2272: "\\lesssim ",
  0x2273: "\\gtrsim ",
  0x2274: "\\not\\lesssim ",
  0x2275: "\\not\\gtrsim ",
  0x2276: "\\lessgtr ",
  0x2277: "\\gtrless ",
  0x2278: "\\not\\lessgtr ",
  0x2279: "\\not\\gtrless ",
  0x227a: "\\prec ",
  0x227b: "\\succ ",
  0x227c: "\\preccurlyeq ",
  0x227d: "\\succcurlyeq ",
  0x227e: "\\precsim ",
  0x227f: "\\succsim ",
  0x2280: "\\nprec ",
  0x2281: "\\nsucc ",
  0x2282: "\\subset ",
  0x2283: "\\supset ",
  0x2284: "\\not\\subset ",
  0x2285: "\\not\\supset ",
  0x2286: "\\subseteq ",
  0x2287: "\\supseteq ",
  0x2288: "\\nsubseteq ",
  0x2289: "\\nsupseteq ",
  0x228a: "\\subsetneq ",
  0x228b: "\\supsetneq ",
  0x228c: "\\cup ",
  0x228d: "\\cap ",
  0x228e: "\\uplus ",
  0x228f: "\\sqsubset ",
  0x2290: "\\sqsupset ",
  0x2291: "\\sqsubseteq ",
  0x2292: "\\sqsupseteq ",
  0x2293: "\\sqcap ",
  0x2294: "\\sqcup ",
  0x2295: "\\oplus ",
  0x2296: "\\ominus ",
  0x2297: "\\otimes ",
  0x2298: "\\oslash ",
  0x2299: "\\odot ",
  0x229a: "\\circledcirc ",
  0x229b: "\\circledast ",
  0x229c: "\\circleddash ",
  0x229d: "\\circleddash ",
  0x229e: "\\boxplus ",
  0x229f: "\\boxminus ",
  0x22a0: "\\boxtimes ",
  0x22a1: "\\boxdot ",
  0x22a2: "\\vdash ",
  0x22a3: "\\dashv ",
  0x22a4: "\\top ",
  0x22a5: "\\bot ",
  0x22a6: "\\vdash ",
  0x22a7: "\\models ",
  0x22a8: "\\models ",
  0x22a9: "\\Vdash ",
  0x22aa: "\\Vvdash ",
  0x22ab: "\\VDash ",
  0x22ac: "\\nvdash ",
  0x22ad: "\\nvDash ",
  0x22ae: "\\nVdash ",
  0x22af: "\\nVDash ",
  0x22b0: "\\vartriangleleft ",
  0x22b1: "\\vartriangleright ",
  0x22b2: "\\trianglelefteq ",
  0x22b3: "\\trianglerighteq ",
  0x22b4: "\\trianglelefteq ",
  0x22b5: "\\trianglerighteq ",
  0x22b6: "\\multimap ",
  0x22b7: "\\multimap ",
  0x22b8: "\\multimap ",
  0x22b9: "\\triangleleft ",
  0x22ba: "\\triangleright ",
  0x22bb: "\\xor ",
  0x22bc: "\\barwedge ",
  0x22bd: "\\veebar ",
  0x22be: "\\rightangle ",
  0x22bf: "\\triangle ",
  0x22c0: "\\bigwedge ",
  0x22c1: "\\bigvee ",
  0x22c2: "\\bigcap ",
  0x22c3: "\\bigcup ",
  0x22c4: "\\diamond ",
  0x22c5: "\\cdot ",
  0x22c6: "\\star ",
  0x22c7: "\\divideontimes ",
  0x22c8: "\\bowtie ",
  0x22c9: "\\ltimes ",
  0x22ca: "\\rtimes ",
  0x22cb: "\\leftthreetimes ",
  0x22cc: "\\rightthreetimes ",
  0x22cd: "\\backsimeq ",
  0x22ce: "\\curlyvee ",
  0x22cf: "\\curlywedge ",
  0x22d0: "\\Subset ",
  0x22d1: "\\Supset ",
  0x22d2: "\\Cap ",
  0x22d3: "\\Cup ",
  0x22d4: "\\pitchfork ",
  0x22d5: "\\lessdot ",
  0x22d6: "\\gtrdot ",
  0x22d7: "\\lll ",
  0x22d8: "\\ggg ",
  0x22d9: "\\lesseqgtr ",
  0x22da: "\\gtreqless ",
  0x22db: "\\lesseqqgtr ",
  0x22dc: "\\gtreqqless ",
  0x22dd: "\\eqslantless ",
  0x22de: "\\eqslantgtr ",
  0x22df: "\\curlyeqprec ",
  0x22e0: "\\curlyeqsucc ",
  0x22e1: "\\not\\preccurlyeq ",
  0x22e2: "\\not\\sqsubseteq ",
  0x22e3: "\\not\\sqsupseteq ",
  0x22e4: "\\sqsubsetneq ",
  0x22e5: "\\sqsupsetneq ",
  0x22e6: "\\lnsim ",
  0x22e7: "\\gnsim ",
  0x22e8: "\\precnsim ",
  0x22e9: "\\succnsim ",
  0x22ea: "\\ntriangleleft ",
  0x22eb: "\\ntriangleright ",
  0x22ec: "\\ntrianglelefteq ",
  0x22ed: "\\ntrianglerighteq ",
  0x22ee: "\\vdots ",
  0x22ef: "\\cdots ",
  0x22f0: "\\ddots ",
  0x22f1: "\\ddots ",
  // Mũi tên
  0x2190: "\\leftarrow ",
  0x2191: "\\uparrow ",
  0x2192: "\\rightarrow ",
  0x2193: "\\downarrow ",
  0x2194: "\\leftrightarrow ",
  0x2195: "\\updownarrow ",
  0x2196: "\\nwarrow ",
  0x2197: "\\nearrow ",
  0x2198: "\\searrow ",
  0x2199: "\\swarrow ",
  0x219a: "\\nleftarrow ",
  0x219b: "\\nrightarrow ",
  0x219c: "\\leftarrow ",
  0x219d: "\\rightarrow ",
  0x21a0: "\\twoheadleftarrow ",
  0x21a1: "\\twoheadrightarrow ",
  0x21a2: "\\leftarrowtail ",
  0x21a3: "\\rightarrowtail ",
  0x21a4: "\\mapsto ",
  0x21a6: "\\mapsto ",
  0x21a9: "\\hookleftarrow ",
  0x21aa: "\\hookrightarrow ",
  0x21ab: "\\looparrowleft ",
  0x21ac: "\\looparrowright ",
  0x21ad: "\\leftrightsquigarrow ",
  0x21ae: "\\nleftrightarrow ",
  0x21af: "\\lightning ",
  0x21b0: "\\Lsh ",
  0x21b1: "\\Rsh ",
  0x21b2: "\\downarrow ",
  0x21b3: "\\downarrow ",
  0x21b6: "\\curvearrowleft ",
  0x21b7: "\\curvearrowright ",
  0x21ba: "\\circlearrowleft ",
  0x21bb: "\\circlearrowright ",
  0x21bc: "\\leftharpoonup ",
  0x21bd: "\\leftharpoondown ",
  0x21be: "\\upharpoonright ",
  0x21bf: "\\upharpoonleft ",
  0x21c0: "\\rightharpoonup ",
  0x21c1: "\\rightharpoondown ",
  0x21c2: "\\downharpoonright ",
  0x21c3: "\\downharpoonleft ",
  0x21c4: "\\rightleftarrows ",
  0x21c5: "\\updownarrow ",
  0x21c6: "\\leftrightarrows ",
  0x21c7: "\\leftleftarrows ",
  0x21c8: "\\upuparrows ",
  0x21c9: "\\rightrightarrows ",
  0x21ca: "\\downdownarrows ",
  0x21cb: "\\leftrightharpoons ",
  0x21cc: "\\rightleftharpoons ",
  0x21cd: "\\nLeftarrow ",
  0x21ce: "\\nLeftrightarrow ",
  0x21cf: "\\nRightarrow ",
  0x21d0: "\\Leftarrow ",
  0x21d1: "\\Uparrow ",
  0x21d2: "\\Rightarrow ",
  0x21d3: "\\Downarrow ",
  0x21d4: "\\Leftrightarrow ",
  0x21d5: "\\Updownarrow ",
  0x21d6: "\\nwarrow ",
  0x21d7: "\\nearrow ",
  0x21d8: "\\searrow ",
  0x21d9: "\\swarrow ",
  0x21da: "\\Lleftarrow ",
  0x21db: "\\Rrightarrow ",
  0x21dc: "\\leftarrow ",
  0x21dd: "\\rightarrow ",
  0x21e0: "\\dashleftarrow ",
  0x21e1: "\\dashuparrow ",
  0x21e2: "\\dashrightarrow ",
  0x21e3: "\\dashdownarrow ",
  0x21e4: "\\leftarrow ",
  0x21e5: "\\rightarrow ",
  0x27f5: "\\longleftarrow ",
  0x27f6: "\\longrightarrow ",
  0x27f7: "\\longleftrightarrow ",
  0x27f8: "\\Longleftarrow ",
  0x27f9: "\\Longrightarrow ",
  0x27fa: "\\Longleftrightarrow ",
  0x27fc: "\\longmapsto ",
  // Ngoặc / hình học / khác
  0x2308: "\\lceil ",
  0x2309: "\\rceil ",
  0x230a: "\\lfloor ",
  0x230b: "\\rfloor ",
  0x2310: "\\neg ",
  0x2318: "\\text{\\textregistered} ",
  0x2329: "\\langle ",
  0x232a: "\\rangle ",
  0x25a0: "\\blacksquare ",
  0x25a1: "\\square ",
  0x25b2: "\\blacktriangle ",
  0x25b3: "\\triangle ",
  0x25b6: "\\blacktriangleright ",
  0x25b7: "\\triangleright ",
  0x25bc: "\\blacktriangledown ",
  0x25bd: "\\triangledown ",
  0x25c0: "\\blacktriangleleft ",
  0x25c1: "\\triangleleft ",
  0x25c6: "\\blacklozenge ",
  0x25c7: "\\lozenge ",
  0x25cb: "\\circ ",
  0x25cf: "\\bullet ",
  0x2605: "\\bigstar ",
  0x2606: "\\star ",
  0x2713: "\\checkmark ",
  0x2717: "\\times ",
  0x27e6: "\\llbracket ",
  0x27e7: "\\rrbracket ",
  0x27e8: "\\langle ",
  0x27e9: "\\rangle ",
  0x27ea: "\\langle ",
  0x27eb: "\\rangle ",
  0x2980: "\\vert ",
  0x2981: "\\vert ",
  0x2982: "\\Vert ",
  0x2983: "\\{ ",
  0x2984: "\\} ",
  0x2985: "(",
  0x2986: ")",
  0x2987: "\\llbracket ",
  0x2988: "\\rrbracket ",
  0x2989: "\\langle ",
  0x298a: "\\rangle ",
  0x298b: "[",
  0x298c: "]",
  0x298d: "\\{ ",
  0x298e: "\\} ",
  0x298f: "\\lfloor ",
  0x2990: "\\rfloor ",
  0x2991: "\\lceil ",
  0x2992: "\\rceil ",
  0x2993: "(",
  0x2994: ")",
  0x2995: "(",
  0x2996: ")",
  0x2997: "\\langle ",
  0x2998: "\\rangle ",
  0x29d8: "\\Vert ",
  0x29d9: "\\Vert ",
  0x29da: "\\Vert ",
  0x2a00: "\\bigodot ",
  0x2a01: "\\bigoplus ",
  0x2a02: "\\bigotimes ",
  0x2a03: "\\bigcup ",
  0x2a04: "\\biguplus ",
  0x2a05: "\\bigsqcap ",
  0x2a06: "\\bigsqcup ",
  0x2a07: "\\bigwedge ",
  0x2a08: "\\bigvee ",
  0x2a09: "\\bigtimes ",
  0x2a0a: "\\coprod ",
  0x2a0b: "\\sum ",
  0x2a0c: "\\iiiint ",
  0x2a0d: "\\int ",
  0x2a0e: "\\int ",
  0x2a0f: "\\int ",
  0x2a10: "\\oint ",
  0x2a11: "\\oint ",
  0x2a12: "\\oint ",
  0x2a13: "\\oint ",
  0x2a14: "\\oint ",
  0x2a15: "\\oint ",
  0x2a16: "\\oint ",
  0x2a17: "\\oint ",
  0x2a18: "\\int ",
  0x2a19: "\\int ",
  0x2a1a: "\\int ",
  0x2a1b: "\\int ",
  0x2a1c: "\\int ",
  // Tập số / chữ đặc biệt
  0x2102: "\\mathbb{C} ",
  0x2107: "\\mathcal{E} ",
  0x210f: "\\hbar ",
  0x2110: "\\mathcal{I} ",
  0x2111: "\\Im ",
  0x2112: "\\mathcal{L} ",
  0x2113: "\\ell ",
  0x2115: "\\mathbb{N} ",
  0x2118: "\\wp ",
  0x2119: "\\mathbb{P} ",
  0x211a: "\\mathbb{Q} ",
  0x211b: "\\mathcal{R} ",
  0x211c: "\\Re ",
  0x211d: "\\mathbb{R} ",
  0x2124: "\\mathbb{Z} ",
  0x2126: "\\Omega ",
  0x2128: "\\mathfrak{Z} ",
  0x212a: "\\mathrm{K} ",
  0x212b: "\\text{\\AA} ",
  0x212c: "\\mathcal{B} ",
  0x212d: "\\mathfrak{C} ",
  0x212e: "\\text{e} ",
  0x212f: "\\mathrm{e} ",
  0x2130: "\\mathcal{E} ",
  0x2131: "\\mathcal{F} ",
  0x2132: "\\mathrm{F} ",
  0x2133: "\\mathcal{M} ",
  0x2134: "\\mathrm{o} ",
  0x2135: "\\aleph ",
  0x2136: "\\beth ",
  0x2137: "\\gimel ",
  0x2138: "\\daleth ",
  0x2145: "\\mathbb{D} ",
  0x2146: "\\mathrm{d} ",
  0x2147: "\\mathrm{e} ",
  0x2148: "\\mathrm{i} ",
  0x2149: "\\mathrm{j} ",
  // Dấu kết hợp (combining) khi đứng riêng
  0x0300: "\\grave{\\ }",
  0x0301: "\\acute{\\ }",
  0x0302: "\\hat{\\ }",
  0x0303: "\\tilde{\\ }",
  0x0304: "\\bar{\\ }",
  0x0306: "\\breve{\\ }",
  0x0307: "\\dot{\\ }",
  0x0308: "\\ddot{\\ }",
  0x030a: "\\mathring{\\ }",
  0x030c: "\\check{\\ }",
  0x20d7: "\\vec{\\ }",
};

// Ký tự vùng riêng (PUA) của font MathType MT Extra hay gặp trong đề thật:
// các biến thể khoảng trắng và dấu gạch dọc (độ dài vectơ).
const PUA_MAP: Record<number, string> = {
  0xec07: "|",
  0xec08: "|",
  0xef00: " ",
  0xef01: " ",
  0xef02: " ",
  0xef03: " ",
  0xef04: " ",
  0xef05: " ",
};

/** Chuyển 1 mã ký tự (mtcode/Unicode) thành LaTeX. */
export function latexChar(code: number): string {
  if (!code) return "";
  const mapped = CHAR_MAP[code] ?? PUA_MAP[code];
  if (mapped !== undefined) return mapped;
  if (code < 0x20) return "";
  // PUA chưa biết: bỏ qua thay vì để ký tự rác vào text.
  if (code >= 0xe000 && code <= 0xf8ff) return "";
  const ch = String.fromCodePoint(code);
  switch (ch) {
    case "#":
      return "\\#";
    case "$":
      return "\\$";
    case "%":
      return "\\%";
    case "&":
      return "\\&";
    case "_":
      return "\\_";
    case "{":
      return "\\{";
    case "}":
      return "\\}";
    case "\\":
      return "\\backslash ";
    case "^":
      return "\\hat{\\ }";
    case "~":
      return "\\sim ";
    case "|":
      return "|";
    case "<":
      return "<";
    case ">":
      return ">";
    default:
      return ch;
  }
}

/** Escape một đoạn text thường khi đặt trong công thức. */
export function latexText(text: string): string {
  let out = "";
  for (const ch of text) {
    out += latexChar(ch.codePointAt(0) ?? 0);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Đọc record MTEF v5
// ---------------------------------------------------------------------------

const REC = {
  END: 0,
  LINE: 1,
  CHAR: 2,
  TMPL: 3,
  PILE: 4,
  MATRIX: 5,
  EMBELL: 6,
  RULER: 7,
  FONT_STYLE_DEF: 8,
  SIZE: 9,
  FULL: 10,
  SUB: 11,
  SUB2: 12,
  SYM: 13,
  SUBSYM: 14,
  COLOR: 15,
  COLOR_DEF: 16,
  FONT_DEF: 17,
  EQN_PREFS: 18,
  ENCODING_DEF: 19,
  FUTURE: 100,
  ROOT: 255,
} as const;

const OPT_NUDGE = 0x08;
const OPT_CHAR_EMBELL = 0x01;
const OPT_CHAR_ENC8 = 0x04;
const OPT_CHAR_ENC16 = 0x10;
const OPT_CHAR_NO_MTCODE = 0x20;
const OPT_LINE_NULL = 0x01;
const OPT_LINE_RULER = 0x02;
const OPT_LINE_LSPACE = 0x04;

interface MtNode {
  tag: number;
  // Dữ liệu kèm theo tùy tag (char/tmpl/pile/matrix/embell/line)
  typeface?: number;
  mtcode?: number;
  selector?: number;
  variation?: number;
  rows?: number;
  cols?: number;
  embellType?: number;
  isNull?: boolean;
  children: MtNode[];
}

class Reader {
  pos = 0;
  constructor(private buf: Buffer) {}
  get eof(): boolean {
    return this.pos >= this.buf.length;
  }
  u8(): number {
    if (this.pos >= this.buf.length) throw new Error("MTEF: hết dữ liệu");
    return this.buf[this.pos++];
  }
  u16(): number {
    const lo = this.u8();
    const hi = this.u8();
    return lo | (hi << 8);
  }
  skip(n: number): void {
    this.pos = Math.min(this.buf.length, this.pos + n);
  }
  nullString(): void {
    while (!this.eof && this.u8() !== 0) {
      /* bỏ qua */
    }
  }
  nudge(): void {
    const b1 = this.u16();
    const b2 = this.u16();
    // Dạng dài: một trong hai giá trị bằng 128 thì theo sau là 2 int16 thật.
    if (b1 === 128 || b2 === 128) {
      this.u16();
      this.u16();
    }
  }
}

function readDimensionArray(r: Reader, count: number): void {
  // Mỗi dimension kết thúc bằng nibble 0xF; đọc nibble tới khi đủ count.
  let done = 0;
  let guard = 0;
  while (done < count) {
    if (++guard > 10000) throw new Error("MTEF: dimension hỏng");
    const ch = r.u8();
    if ((ch >> 4) === 0x0f) done++;
    if (done < count && (ch & 0x0f) === 0x0f) done++;
  }
}

function readEqnPrefs(r: Reader): void {
  r.u8(); // options
  readDimensionArray(r, r.u8()); // sizes
  readDimensionArray(r, r.u8()); // spaces
  const styles = r.u8();
  for (let i = 0; i < styles; i++) {
    const c = r.u8();
    if (c !== 0) r.u8();
  }
}

function readRecords(buf: Buffer): MtNode[] {
  const r = new Reader(buf);
  // Header MTEF v5: ver, platform, product, version, subversion,
  // application (null-terminated), inline flag.
  const ver = r.u8();
  if (ver !== 5 && ver !== 4 && ver !== 3) {
    throw new Error(`MTEF: phiên bản không hỗ trợ (${ver})`);
  }
  r.u8();
  r.u8();
  r.u8();
  r.u8();
  r.nullString();
  r.u8();

  const nodes: MtNode[] = [];
  while (!r.eof) {
    const tag = r.u8();
    if (tag >= REC.FUTURE) {
      // Record tương lai: byte tiếp theo là độ dài cần bỏ qua.
      r.skip(r.u8());
      continue;
    }
    switch (tag) {
      case REC.END:
        nodes.push({ tag, children: [] });
        break;
      case REC.LINE: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        if (options & OPT_LINE_LSPACE) r.u8();
        if (options & OPT_LINE_RULER) {
          const stops = r.u8();
          for (let i = 0; i < stops; i++) {
            r.u8();
            r.u16();
          }
        }
        nodes.push({
          tag,
          isNull: (options & OPT_LINE_NULL) !== 0,
          children: [],
        });
        break;
      }
      case REC.CHAR: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        const typeface = r.u8();
        let mtcode = 0;
        if (!(options & OPT_CHAR_NO_MTCODE)) mtcode = r.u16();
        if (options & OPT_CHAR_ENC8) {
          const bits8 = r.u8();
          if (!mtcode) mtcode = bits8;
        }
        if (options & OPT_CHAR_ENC16) {
          const bits16 = r.u16();
          if (!mtcode) mtcode = bits16;
        }
        void OPT_CHAR_EMBELL;
        nodes.push({ tag, typeface, mtcode, children: [] });
        break;
      }
      case REC.TMPL: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        const selector = r.u8();
        const b1 = r.u8();
        let variation: number;
        if (b1 & 0x80) {
          variation = (b1 & 0x7f) | (r.u8() << 8);
        } else {
          variation = b1;
        }
        r.u8(); // template options
        nodes.push({ tag, selector, variation, children: [] });
        break;
      }
      case REC.PILE: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        r.u8(); // halign
        r.u8(); // valign
        nodes.push({ tag, children: [] });
        break;
      }
      case REC.MATRIX: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        r.u8(); // valign
        r.u8(); // h_just
        r.u8(); // v_just
        const rows = r.u8();
        const cols = r.u8();
        nodes.push({ tag, rows, cols, children: [] });
        // Sau matrix có 2 line rỗng (phân vùng hàng/cột) cần khớp END.
        nodes.push({ tag: REC.LINE, isNull: false, children: [] });
        nodes.push({ tag: REC.LINE, isNull: false, children: [] });
        break;
      }
      case REC.EMBELL: {
        const options = r.u8();
        if (options & OPT_NUDGE) r.nudge();
        const embellType = r.u8();
        nodes.push({ tag, embellType, children: [] });
        break;
      }
      case REC.FONT_STYLE_DEF:
        // Hai byte: chỉ số style + chỉ số font def (không có tên).
        r.u8();
        r.u8();
        break;
      case REC.SIZE:
        r.u8();
        r.u8();
        break;
      case REC.FULL:
      case REC.SUB:
      case REC.SUB2:
      case REC.SYM:
      case REC.SUBSYM:
        break;
      case REC.COLOR:
        r.u8();
        break;
      case REC.COLOR_DEF: {
        const options = r.u8();
        const values = options & 0x01 ? 4 : 3; // CMYK / RGB
        for (let i = 0; i < values; i++) r.u16();
        if (options & 0x04) r.nullString();
        break;
      }
      case REC.FONT_DEF:
        r.u8();
        r.nullString();
        break;
      case REC.EQN_PREFS:
        readEqnPrefs(r);
        break;
      case REC.ENCODING_DEF:
        r.nullString();
        break;
      default:
        throw new Error(`MTEF: record lạ ${tag}`);
    }
  }
  return nodes;
}

// Embellishment dạng tiền tố (đặt trước ký tự được trang trí) và hậu tố (prime).
const EMBELL_PREFIX: Record<number, string> = {
  2: "\\dot ",
  3: "\\ddot ",
  4: "\\dddot ",
  8: "\\tilde ",
  9: "\\hat ",
  10: "\\not ",
  11: "\\vec ",
  12: "\\overleftarrow ",
  13: "\\overleftrightarrow ",
  16: "\\bar ",
  17: "\\bar ",
  19: "\\overset{\\frown} ",
  20: "\\overset{\\smile} ",
  24: "\\ddddot ",
};
const EMBELL_SUFFIX: Record<number, string> = {
  5: "'",
  6: "''",
  7: "'",
  18: "'''",
};

function makeAst(nodes: MtNode[]): MtNode {
  const root: MtNode = { tag: REC.ROOT, children: [] };
  const stack: MtNode[] = [root];
  for (const node of nodes) {
    const parent = stack[stack.length - 1] ?? root;
    switch (node.tag) {
      case REC.END:
        if (stack.length > 1) stack.pop();
        break;
      case REC.LINE:
        parent.children.push(node);
        if (!node.isNull) stack.push(node);
        break;
      case REC.TMPL:
      case REC.PILE:
      case REC.MATRIX:
        parent.children.push(node);
        stack.push(node);
        break;
      case REC.EMBELL: {
        parent.children.push(node);
        // Tiền tố (hat/dot/bar/vec...): đổi chỗ với phần tử trước để render
        // thành \hat x thay vì x\hat. Prime giữ nguyên vị trí hậu tố.
        const t = node.embellType ?? 0;
        if (EMBELL_PREFIX[t] && parent.children.length >= 2) {
          const last = parent.children.length - 1;
          const tmp = parent.children[last - 1];
          parent.children[last - 1] = parent.children[last];
          parent.children[last] = tmp;
        }
        stack.push(node);
        break;
      }
      case REC.CHAR:
        parent.children.push(node);
        break;
      default:
        break;
    }
  }
  return root;
}

// ---------------------------------------------------------------------------
// Render cây MTEF thành LaTeX
// ---------------------------------------------------------------------------

function slot(node: MtNode | undefined): string {
  if (!node) return "";
  return renderNode(node).trim();
}

function brace(s: string): string {
  return s ? `{${s}}` : "{}";
}

const FENCE_DEFAULT: Record<number, [string, string]> = {
  0: ["\\langle", "\\rangle"], // angle
  1: ["(", ")"], // paren
  2: ["\\{", "\\}"], // brace
  3: ["[", "]"], // brack
  4: ["|", "|"], // bar
  5: ["\\|", "\\|"], // dbar
  6: ["\\lfloor", "\\rfloor"], // floor
  7: ["\\lceil", "\\rceil"], // ceiling
  8: ["\\llbracket", "\\rrbracket"], // obrack
};

function fenceChar(s: string, fallback: string): string {
  const t = s.trim();
  if (!t) return fallback;
  if (t === "{" || t === "\\{") return "\\{";
  if (t === "}" || t === "\\}") return "\\}";
  return t;
}

const BIG_OP: Record<number, string> = {
  15: "\\int",
  16: "\\sum",
  17: "\\prod",
  18: "\\coprod",
  19: "\\bigcup",
  20: "\\bigcap",
  21: "\\int",
  22: "\\sum",
};

function renderTemplate(node: MtNode): string {
  const sel = node.selector ?? -1;
  const variation = node.variation ?? 0;
  const kids = node.children;
  const s0 = slot(kids[0]);
  const s1 = slot(kids[1]);
  const s2 = slot(kids[2]);
  const s3 = slot(kids[3]);

  // Fences 0..8 và interval 9: slot [main, left, right]
  if (sel >= 0 && sel <= 9) {
    const [dl, dr] = FENCE_DEFAULT[sel] ?? ["(", ")"];
    const left = fenceChar(s1, variation & 0x0001 || sel === 9 ? dl : ".");
    const right = fenceChar(s2, variation & 0x0002 || sel === 9 ? dr : ".");
    if (sel === 2 && s0.includes("\\begin{array}")) {
      // Hệ phương trình: \left\{ \begin{array}{l} ... \end{array} \right.
      return `\\left${left} ${s0} \\right${right}`;
    }
    return `\\left${left} ${s0} \\right${right}`;
  }

  switch (sel) {
    case 10: // root: [main, radicand]
      return s1 ? `\\sqrt[${s1}]${brace(s0)}` : `\\sqrt${brace(s0)}`;
    case 11: // fraction: [num, den]
      if (variation & 0x0002) return `${brace(s0)}/${brace(s1)}`;
      return `\\frac${brace(s0)}${brace(s1)}`;
    case 12: // underbar
      return `\\underline${brace(s0)}`;
    case 13: // overbar
      return `\\overline${brace(s0)}`;
    case 14: {
      // arrow: [top, bottom]
      const dbl = (variation & 0x0003) === 1;
      const left = (variation & 0x0010) !== 0;
      const right = (variation & 0x0020) !== 0;
      if (!s0 && !s1) {
        if (dbl) return left && !right ? "\\Leftarrow " : "\\Rightarrow ";
        return left && !right ? "\\leftarrow " : "\\rightarrow ";
      }
      const cmd = left && !right ? "\\xleftarrow" : "\\xrightarrow";
      return `${cmd}${s1 ? `[${s1}]` : ""}${brace(s0)}`;
    }
    case 15:
    case 16:
    case 17:
    case 18:
    case 19:
    case 20:
    case 21:
    case 22: {
      // Big operator: [main, lower, upper, operator?]
      let op = s3 || BIG_OP[sel] || "\\sum";
      if (sel === 15) {
        const kind = variation & 0x000f;
        if (kind === 2) op = "\\iint";
        else if (kind === 3) op = "\\iiint";
        else if (kind >= 4) op = "\\oint";
      }
      const lower = s1 ? `_{${s1}}` : "";
      const upper = s2 ? `^{${s2}}` : "";
      return `${op}${lower}${upper} ${s0}`;
    }
    case 23: {
      // limits: [main, lower, upper]
      const main = s0.replace(/\\mathrm\{([^}]*)\}/g, "$1").trim();
      if (/^lim$/i.test(main)) {
        return `\\lim${s1 ? `_{${s1}}` : ""} `;
      }
      return `\\mathop${brace(s0)}${s1 ? `\\limits_{${s1}}` : ""}`;
    }
    case 24: // hbrace: [main, slot]
      return variation & 0x0001
        ? `\\overbrace${brace(s0)}${s1 ? `^{${s1}}` : ""}`
        : `\\underbrace${brace(s0)}${s1 ? `_{${s1}}` : ""}`;
    case 25: // hbrack
      return variation & 0x0001
        ? `\\overbracket${brace(s0)}${s1 ? `^{${s1}}` : ""}`
        : `\\underbracket${brace(s0)}${s1 ? `_{${s1}}` : ""}`;
    case 26: // long division: [main, upper?]
      return s1 ? `${s1}\\overline{\\left. ${s0} \\right)}` : s0;
    case 27: // sub: [sub, sup]
    case 28: // sup: [sub, sup]
    case 29: {
      // subsup: [sub, sup]
      const sub = s0 ? `_{${s0}}` : "";
      const sup = s1 ? `^{${s1}}` : "";
      return `${sub}${sup}`;
    }
    case 30: // dirac: [main, ...]
      return `\\left\\langle ${s0} \\right\\rangle`;
    case 31: {
      // vector: [main]
      const left = (variation & 0x0001) !== 0;
      const right = (variation & 0x0002) !== 0;
      const under = (variation & 0x0004) !== 0;
      if (under) return `\\underrightarrow${brace(s0)}`;
      if (left && right) return `\\overleftrightarrow${brace(s0)}`;
      if (left) return `\\overleftarrow${brace(s0)}`;
      // Một ký tự thì \vec gọn hơn; nhiều ký tự dùng \overrightarrow.
      const plain = s0.replace(/\\[a-zA-Z]+ ?/g, "").trim();
      return plain.length <= 1
        ? `\\vec${brace(s0)}`
        : `\\overrightarrow${brace(s0)}`;
    }
    case 32: // tilde: [main, top]
      return `\\tilde${brace(s0)}`;
    case 33: // hat: [main, top]
      return `\\hat${brace(s0)}`;
    case 34: // arc: [main, top]
      return `\\overset{\\frown}${brace(s0)}`;
    case 35: // joint status: [main, top]
      return s1 ? `\\overset${brace(s1)}${brace(s0)}` : s0;
    case 36: // strike
      return `\\cancel${brace(s0)}`;
    case 37: // box
      return `\\boxed${brace(s0)}`;
    default:
      // Template lạ: nối các slot lại để không mất nội dung.
      return kids.map((k) => slot(k)).filter(Boolean).join(" ");
  }
}

function renderNode(node: MtNode): string {
  switch (node.tag) {
    case REC.ROOT:
    case REC.LINE:
      return node.children.map(renderNode).join("");
    case REC.CHAR: {
      const code = node.mtcode ?? 0;
      if (!code) return "";
      return latexChar(code);
    }
    case REC.TMPL:
      return renderTemplate(node);
    case REC.PILE: {
      const lines = node.children
        .map((c) => slot(c))
        .filter((s) => s.length > 0);
      if (lines.length === 0) return "";
      if (lines.length === 1) return lines[0];
      return `\\begin{array}{l} ${lines.join(" \\\\ ")} \\end{array}`;
    }
    case REC.MATRIX: {
      const rows = node.rows ?? 0;
      const cols = node.cols ?? 0;
      let cells = node.children.map((c) => slot(c));
      // Hai line đầu là phân vùng hàng/cột (rỗng) — bỏ nếu khớp số ô.
      if (rows > 0 && cols > 0 && cells.length === rows * cols + 2) {
        cells = cells.slice(2);
      } else if (cells.length > 0 && cells[0] === "" && cells[1] === "") {
        cells = cells.slice(2);
      }
      if (cols <= 0) return cells.filter(Boolean).join(" ");
      const outRows: string[] = [];
      for (let i = 0; i < cells.length; i += cols) {
        outRows.push(cells.slice(i, i + cols).join(" & "));
      }
      const colSpec = "c".repeat(cols);
      return `\\begin{array}{${colSpec}} ${outRows.join(" \\\\ ")} \\end{array}`;
    }
    case REC.EMBELL: {
      const t = node.embellType ?? 0;
      return EMBELL_PREFIX[t] ?? EMBELL_SUFFIX[t] ?? "";
    }
    default:
      return node.children.map(renderNode).join("");
  }
}

const FUNCTION_NAMES = [
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "log",
  "ln",
  "lim",
  "max",
  "min",
  "exp",
  "det",
  "gcd",
  "deg",
];

function postProcess(latex: string): string {
  let s = latex.replace(/\s+/g, " ").trim();
  // Tên hàm viết liền: sin, cos... -> \sin, \cos (không đụng lệnh đã có \).
  for (const name of FUNCTION_NAMES) {
    const re = new RegExp(`(?<![\\\\a-zA-Z])${name}(?![a-zA-Z])`, "g");
    s = s.replace(re, `\\${name} `);
  }
  s = s
    .replace(/\\left\. \\right\./g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

/**
 * Chuyển body MTEF (sau header 28 byte EQNOLEFILEHDR của stream
 * "Equation Native") thành LaTeX không kèm dấu $.
 * Ném Error nếu dữ liệu hỏng/không phải MTEF.
 */
export function mtefToLatex(body: Buffer): string {
  const nodes = readRecords(body);
  const ast = makeAst(nodes);
  const latex = postProcess(renderNode(ast));
  if (!latex) throw new Error("MTEF: công thức rỗng");
  return latex;
}
