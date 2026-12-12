// Tự sửa JSON AI trả về chứa LaTeX/TikZ chưa escape (copy từ app Tạo Đề Tương Tự đã kiểm chứng).

/**
 * Sửa JSON do AI trả về khi chứa LaTeX/TikZ chưa escape đúng — lỗi thực
 * tế trên live: đề gốc nhiều công thức nên Gemini viết "\frac", "\vec",
 * "\begin{tikzpicture}" với MỘT dấu gạch chéo trong chuỗi JSON, hoặc
 * xuống dòng thật trong khối TikZ, khiến JSON.parse ném lỗi (hoặc tệ
 * hơn: "\frac" parse "thành công" thành ký tự form-feed + "rac").
 *
 * Quét chuỗi theo trạng thái trong/ngoài string và sửa:
 * - Trong string: ký tự điều khiển thô (xuống dòng thật...) -> escape.
 * - "\x" với x là chữ cái không phải escape JSON hợp lệ (\v, \i, \s...)
 *   -> đây là lệnh LaTeX, escape thành "\\x".
 * - "\b \f \n \r \t" + chữ thường ngay sau (\begin, \frac, \nu, \text,
 *   \rightarrow...) -> lệnh LaTeX, escape dấu gạch chéo. "\n" + chữ hoa/
 *   số/khoảng trắng/dấu ngoặc -> giữ nguyên là xuống dòng thật.
 * - "\u" không đủ 4 số hex (\cup, \underline) -> lệnh LaTeX, escape.
 * - "\(", "\[", "\{", "\$", "\%", "\,"... -> escape dấu gạch chéo.
 * - Ngoài string: bỏ dấu phẩy thừa trước ] hoặc }.
 * JSON vốn đã đúng (\\frac đã escape, \n xuống dòng) đi qua không đổi.
 * (Export để test trực tiếp.)
 */
export function repairJsonText(input: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') {
        inString = true;
        out += ch;
      } else if (ch === ",") {
        // Bỏ dấu phẩy thừa: "," rồi tới "]" hoặc "}" (bỏ qua khoảng trắng).
        let j = i + 1;
        while (j < input.length && /\s/.test(input[j])) j++;
        if (input[j] === "]" || input[j] === "}") {
          continue;
        }
        out += ch;
      } else if (ch < " " && ch !== "\n" && ch !== "\r" && ch !== "\t") {
        out += " ";
      } else {
        out += ch;
      }
      continue;
    }
    // Đang trong string.
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === "\n") { out += "\\n"; continue; }
    if (ch === "\r") { out += "\\r"; continue; }
    if (ch === "\t") { out += "\\t"; continue; }
    if (ch < " ") { out += " "; continue; }
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    // Dấu gạch chéo ngược trong string: quyết định theo ký tự sau.
    const next = input[i + 1] ?? "";
    if (next === '"' || next === "\\" || next === "/") {
      // Escape JSON hợp lệ (kể cả \\frac đã escape đúng) — giữ nguyên.
      out += ch + next;
      i++;
      continue;
    }
    if (next === "u") {
      const hex = input.slice(i + 2, i + 6);
      const after = input[i + 6] ?? "";
      if (/^[0-9a-fA-F]{4}$/.test(hex) && !/[a-zA-Z]/.test(after)) {
        out += input.slice(i, i + 6);
        i += 5;
      } else {
        // \cup, \underline... — lệnh LaTeX.
        out += "\\\\u";
        i++;
      }
      continue;
    }
    if ("bfnrt".includes(next)) {
      const after = input[i + 2] ?? "";
      if (/[a-z]/.test(after)) {
        // \begin, \frac, \nu, \node, \text, \times, \rightarrow...
        out += "\\\\" + next;
        i++;
      } else {
        // Xuống dòng/tab thật do AI chủ ý viết.
        out += ch + next;
        i++;
      }
      continue;
    }
    // Mọi trường hợp còn lại (\vec, \infty, \sqrt, \(, \[, \{, \$, \%,
    // dấu gạch chéo cuối string...) đều là LaTeX/chữ thường: escape nó.
    out += "\\\\";
    // Không tăng i: ký tự sau được xử lý bình thường ở vòng kế.
  }
  return out;
}

/**
 * Đóng JSON bị cắt cụt (AI hết token giữa chừng): đóng string đang mở
 * (bỏ escape dở dang ở cuối), bỏ dấu phẩy thừa cuối, rồi đóng các
 * ngoặc { [ còn mở theo thứ tự ngược. Câu hỏi bị cắt dở sẽ bị
 * parseExamJson loại ở bước validate, các câu hoàn chỉnh vẫn giữ được.
 */
export function closeTruncatedJson(input: string): string {
  const stack: string[] = [];
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (ch === "\\") i++; // bỏ qua ký tự được escape
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = input;
  if (inString) {
    // Bỏ escape dở dang ở cuối string trước khi đóng ngoặc kép.
    out = out.replace(/\\+$/, (m) =>
      m.length % 2 === 1 ? m.slice(0, -1) : m
    );
    out += '"';
  }
  out = out.replace(/,\s*$/, "");
  for (let i = stack.length - 1; i >= 0; i--) {
    out += stack[i] === "{" ? "}" : "]";
  }
  return out;
}

