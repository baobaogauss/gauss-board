import { getLocale, type Locale } from '../i18n';
import type {
  CurriculumGrade,
  CurriculumScope,
  CurriculumSemester,
  CurriculumViolation,
  LessonScript,
} from './types';

// =============================================================================
// Complete Vietnamese GDPT 2018 / SGK Kết Nối Tri Thức (KNTT) 2026 Catalog
// Grade 6 -> Grade 12, organized by Grade -> Chapter -> Individual Lesson!
// Locking ANY lesson strictly forbids ALL knowledge from later lessons.
// =============================================================================

export interface KnttLesson {
  id: string;
  title: string;
  semester: 1 | 2;
  /** Global strict chronological index: grade * 1000 + seq (strictly increasing!) */
  order: number;
}

export interface KnttChapter {
  id: string;
  grade: CurriculumGrade;
  semester: 1 | 2;
  title: string;
  lessons: KnttLesson[];
}

export const KNTT_CATALOG: readonly KnttChapter[] = [
  // ============================ TOÁN 6 (KNTT) ================================
  {
    id: 'kntt-6-c1',
    grade: 6,
    semester: 1,
    title: 'Chương I: Tập hợp các số tự nhiên',
    lessons: [
      { id: '6-b1', title: 'Bài 1–5: Tập hợp, phép cộng trừ nhân chia số tự nhiên', semester: 1, order: 6010 },
      { id: '6-b6', title: 'Bài 6–7: Lũy thừa với số mũ tự nhiên & Thứ tự phép tính', semester: 1, order: 6020 },
    ],
  },
  {
    id: 'kntt-6-c2',
    grade: 6,
    semester: 1,
    title: 'Chương II: Tính chia hết trong tập hợp số tự nhiên',
    lessons: [
      { id: '6-b8', title: 'Bài 8–9: Quan hệ chia hết, Dấu hiệu chia hết 2, 3, 5, 9', semester: 1, order: 6030 },
      { id: '6-b10', title: 'Bài 10–12: Số nguyên tố, ƯCLN và BCNN', semester: 1, order: 6040 },
    ],
  },
  {
    id: 'kntt-6-c3',
    grade: 6,
    semester: 1,
    title: 'Chương III: Số nguyên',
    lessons: [
      { id: '6-b13', title: 'Bài 13–17: Tập hợp số nguyên, cộng trừ nhân chia, quy tắc dấu ngoặc', semester: 1, order: 6050 },
    ],
  },
  {
    id: 'kntt-6-c4',
    grade: 6,
    semester: 1,
    title: 'Chương IV–V: Hình phẳng thực tiễn & Tính đối xứng',
    lessons: [
      { id: '6-b18', title: 'Bài 18–20: Tam giác đều, Hình vuông, Lục giác đều, Chu vi & Diện tích', semester: 1, order: 6060 },
      { id: '6-b21', title: 'Bài 21–22: Hình có trục đối xứng & Hình có tâm đối xứng', semester: 1, order: 6070 },
    ],
  },
  {
    id: 'kntt-6-c6',
    grade: 6,
    semester: 2,
    title: 'Chương VI–VII: Phân số & Số thập phân',
    lessons: [
      { id: '6-b23', title: 'Bài 23–27: Phân số & Các phép tính với phân số', semester: 2, order: 6110 },
      { id: '6-b28', title: 'Bài 28–31: Số thập phân, Tỉ số & Tỉ số phần trăm', semester: 2, order: 6120 },
    ],
  },
  {
    id: 'kntt-6-c8',
    grade: 6,
    semester: 2,
    title: 'Chương VIII: Những hình hình học cơ bản',
    lessons: [
      { id: '6-b32', title: 'Bài 32–34: Điểm, đường thẳng, tia, đoạn thẳng & trung điểm', semester: 2, order: 6130 },
      { id: '6-b36', title: 'Bài 36–37: Góc & Số đo góc', semester: 2, order: 6140 },
    ],
  },

  // ============================ TOÁN 7 (KNTT) ================================
  {
    id: 'kntt-7-c1',
    grade: 7,
    semester: 1,
    title: 'Chương I: Số hữu tỉ',
    lessons: [
      { id: '7-b1', title: 'Bài 1–2: Tập hợp số hữu tỉ & Cộng trừ nhân chia số hữu tỉ', semester: 1, order: 7010 },
      { id: '7-b3', title: 'Bài 3–4: Lũy thừa số hữu tỉ & Thứ tự phép tính, quy tắc chuyển vế', semester: 1, order: 7020 },
    ],
  },
  {
    id: 'kntt-7-c2',
    grade: 7,
    semester: 1,
    title: 'Chương II: Số thực',
    lessons: [
      { id: '7-b5', title: 'Bài 5–6: Số thập phân vô hạn tuần hoàn, Số vô tỉ & Căn bậc hai số học', semester: 1, order: 7030 },
      { id: '7-b7', title: 'Bài 7: Tập hợp các số thực & Giá trị tuyệt đối', semester: 1, order: 7040 },
    ],
  },
  {
    id: 'kntt-7-c3',
    grade: 7,
    semester: 1,
    title: 'Chương III: Góc và đường thẳng song song',
    lessons: [
      { id: '7-b8', title: 'Bài 8: Góc ở vị trí đặc biệt & Tia phân giác của một góc', semester: 1, order: 7050 },
      { id: '7-b9', title: 'Bài 9: Hai đường thẳng song song và dấu hiệu nhận biết', semester: 1, order: 7060 },
      { id: '7-b10', title: 'Bài 10–11: Tiên đề Euclid, Tính chất hai đường thẳng song song & Định lí', semester: 1, order: 7070 },
    ],
  },
  {
    id: 'kntt-7-c4',
    grade: 7,
    semester: 1,
    title: 'Chương IV: Tam giác bằng nhau',
    lessons: [
      { id: '7-b12', title: 'Bài 12: Tổng các góc trong một tam giác', semester: 1, order: 7080 },
      { id: '7-b13', title: 'Bài 13: Hai tam giác bằng nhau — Trường hợp c.c.c', semester: 1, order: 7090 },
      { id: '7-b14', title: 'Bài 14: Trường hợp bằng nhau c.g.c và g.c.g', semester: 1, order: 7100 },
      { id: '7-b15', title: 'Bài 15: Các trường hợp bằng nhau của tam giác vuông', semester: 1, order: 7110 },
      { id: '7-b16', title: 'Bài 16: Tam giác cân & Đường trung trực của đoạn thẳng', semester: 1, order: 7120 },
    ],
  },
  {
    id: 'kntt-7-c6',
    grade: 7,
    semester: 2,
    title: 'Chương VI–VII: Tỉ lệ thức & Đa thức một biến',
    lessons: [
      { id: '7-b20', title: 'Bài 20–23: Tỉ lệ thức, Dãy tỉ số bằng nhau, Đại lượng tỉ lệ thuận/nghịch', semester: 2, order: 7150 },
      { id: '7-b24', title: 'Bài 24–28: Biểu thức đại số, Đa thức một biến & Cộng trừ nhân chia đa thức', semester: 2, order: 7160 },
    ],
  },
  {
    id: 'kntt-7-c9',
    grade: 7,
    semester: 2,
    title: 'Chương IX: Quan hệ giữa các yếu tố trong một tam giác',
    lessons: [
      { id: '7-b31', title: 'Bài 31–32: Quan hệ giữa góc và cạnh đối diện, Đường vuông góc & đường xiên', semester: 2, order: 7170 },
      { id: '7-b33', title: 'Bài 33: Quan hệ giữa ba cạnh của một tam giác (BĐT tam giác)', semester: 2, order: 7180 },
      { id: '7-b34', title: 'Bài 34–35: Sự đồng quy của 3 đường trung tuyến, phân giác, trung trực, đường cao', semester: 2, order: 7190 },
    ],
  },

  // ============================ TOÁN 8 (KNTT) ================================
  {
    id: 'kntt-8-c1',
    grade: 8,
    semester: 1,
    title: 'Chương I–II: Đa thức & Hằng đẳng thức đáng nhớ',
    lessons: [
      { id: '8-b1', title: 'Bài 1–5: Đơn thức, Đa thức, Phép cộng trừ nhân chia đa thức', semester: 1, order: 8010 },
      { id: '8-b6', title: 'Bài 6–8: 7 Hằng đẳng thức đáng nhớ', semester: 1, order: 8020 },
      { id: '8-b9', title: 'Bài 9: Phân tích đa thức thành nhân tử', semester: 1, order: 8030 },
    ],
  },
  {
    id: 'kntt-8-c3',
    grade: 8,
    semester: 1,
    title: 'Chương III: Tứ giác',
    lessons: [
      { id: '8-b10', title: 'Bài 10: Tứ giác (Tổng 4 góc = 360°)', semester: 1, order: 8040 },
      { id: '8-b11', title: 'Bài 11: Hình thang cân', semester: 1, order: 8050 },
      { id: '8-b12', title: 'Bài 12: Hình bình hành', semester: 1, order: 8060 },
      { id: '8-b13', title: 'Bài 13: Hình chữ nhật (Đường trung tuyến ứng với cạnh huyền)', semester: 1, order: 8070 },
      { id: '8-b14', title: 'Bài 14: Hình thoi và Hình vuông', semester: 1, order: 8080 },
    ],
  },
  {
    id: 'kntt-8-c4',
    grade: 8,
    semester: 1,
    title: 'Chương IV: Định lí Thalès',
    lessons: [
      { id: '8-b15', title: 'Bài 15: Định lí Thalès trong tam giác', semester: 1, order: 8090 },
      { id: '8-b16', title: 'Bài 16: Đường trung bình của tam giác', semester: 1, order: 8100 },
      { id: '8-b17', title: 'Bài 17: Tính chất đường phân giác của tam giác', semester: 1, order: 8110 },
    ],
  },
  {
    id: 'kntt-8-c6',
    grade: 8,
    semester: 2,
    title: 'Chương VI–VII: Phân thức đại số, PT bậc nhất & Hàm số bậc nhất',
    lessons: [
      { id: '8-b21', title: 'Bài 21–24: Phân thức đại số & Các phép tính phân thức', semester: 2, order: 8140 },
      { id: '8-b25', title: 'Bài 25–26: Phương trình bậc nhất một ẩn & Giải bài toán bằng lập PT', semester: 2, order: 8150 },
      { id: '8-b27', title: 'Bài 27–29: Khái niệm hàm số, Hàm số bậc nhất & Hệ số góc', semester: 2, order: 8160 },
    ],
  },
  {
    id: 'kntt-8-c9',
    grade: 8,
    semester: 2,
    title: 'Chương IX: Tam giác đồng dạng & Định lí Pythagore',
    lessons: [
      { id: '8-b33', title: 'Bài 33–34: Hai tam giác đồng dạng (c.c.c, c.g.c, g.g)', semester: 2, order: 8170 },
      { id: '8-b35', title: 'Bài 35: Định lí Pythagore và ứng dụng', semester: 2, order: 8180 },
      { id: '8-b36', title: 'Bài 36: Các trường hợp đồng dạng của hai tam giác vuông', semester: 2, order: 8190 },
    ],
  },

  // ============================ TOÁN 9 (KNTT) ================================
  {
    id: 'kntt-9-c1',
    grade: 9,
    semester: 1,
    title: 'Chương I–II: Hệ PT bậc nhất 2 ẩn & Bất đẳng thức, BPT bậc nhất',
    lessons: [
      { id: '9-b1', title: 'Bài 1–3: Phương trình & Hệ hai phương trình bậc nhất hai ẩn', semester: 1, order: 9010 },
      { id: '9-b4', title: 'Bài 4–6: Phương trình quy về bậc nhất, Bất đẳng thức & BPT bậc nhất', semester: 1, order: 9020 },
    ],
  },
  {
    id: 'kntt-9-c3',
    grade: 9,
    semester: 1,
    title: 'Chương III: Căn bậc hai và Căn bậc ba',
    lessons: [
      { id: '9-b7', title: 'Bài 7–10: Căn bậc hai, Khai căn tích thương, Rút gọn căn thức & Căn bậc ba', semester: 1, order: 9030 },
    ],
  },
  {
    id: 'kntt-9-c4',
    grade: 9,
    semester: 1,
    title: 'Chương IV: Hệ thức lượng trong tam giác vuông',
    lessons: [
      { id: '9-b11', title: 'Bài 11: Tỉ số lượng giác của góc nhọn (sin, cos, tan, cot)', semester: 1, order: 9040 },
      { id: '9-b12', title: 'Bài 12: Một số hệ thức giữa cạnh, góc trong tam giác vuông', semester: 1, order: 9050 },
    ],
  },
  {
    id: 'kntt-9-c5',
    grade: 9,
    semester: 1,
    title: 'Chương V: Đường tròn',
    lessons: [
      { id: '9-b13', title: 'Bài 13–14: Mở đầu đường tròn, Cung và dây của đường tròn', semester: 1, order: 9060 },
      { id: '9-b15', title: 'Bài 15: Độ dài cung tròn, Diện tích hình quạt tròn', semester: 1, order: 9070 },
      { id: '9-b16', title: 'Bài 16–17: Vị trí tương đối của đường thẳng, hai đường tròn & Tiếp tuyến', semester: 1, order: 9080 },
    ],
  },
  {
    id: 'kntt-9-c6',
    grade: 9,
    semester: 2,
    title: 'Chương VI: Hàm số y = ax² & Phương trình bậc hai',
    lessons: [
      { id: '9-b18', title: 'Bài 18: Hàm số y = ax² (a ≠ 0)', semester: 2, order: 9110 },
      { id: '9-b19', title: 'Bài 19: Phương trình bậc hai một ẩn & Công thức nghiệm Δ, Δ′', semester: 2, order: 9120 },
      { id: '9-b20', title: 'Bài 20–21: Định lí Viète và ứng dụng', semester: 2, order: 9130 },
    ],
  },
  {
    id: 'kntt-9-c9',
    grade: 9,
    semester: 2,
    title: 'Chương IX: Đường tròn ngoại tiếp, nội tiếp & Tứ giác nội tiếp',
    lessons: [
      { id: '9-b27', title: 'Bài 27: Góc nội tiếp', semester: 2, order: 9140 },
      { id: '9-b28', title: 'Bài 28: Đường tròn ngoại tiếp và đường tròn nội tiếp tam giác', semester: 2, order: 9150 },
      { id: '9-b29', title: 'Bài 29: Tứ giác nội tiếp (chuẩn GDPT 2018)', semester: 2, order: 9160 },
      { id: '9-b30', title: 'Bài 30–32: Đa giác đều & Hình trụ, hình nón, hình cầu', semester: 2, order: 9170 },
    ],
  },

  // ============================ TOÁN 10 (KNTT) ===============================
  {
    id: 'kntt-10-c1',
    grade: 10,
    semester: 1,
    title: 'Chương I–II: Mệnh đề, Tập hợp & BPT, Hệ BPT bậc nhất hai ẩn',
    lessons: [
      { id: '10-b1', title: 'Bài 1–2: Mệnh đề & Tập hợp, Các phép toán trên tập hợp', semester: 1, order: 10010 },
      { id: '10-b3', title: 'Bài 3–4: Bất phương trình & Hệ bất phương trình bậc nhất hai ẩn', semester: 1, order: 10020 },
    ],
  },
  {
    id: 'kntt-10-c3',
    grade: 10,
    semester: 1,
    title: 'Chương III: Hệ thức lượng trong tam giác',
    lessons: [
      { id: '10-b5', title: 'Bài 5: Giá trị lượng giác của một góc từ 0° đến 180°', semester: 1, order: 10030 },
      { id: '10-b6', title: 'Bài 6: Định lí Côsin, Định lí Sin & Diện tích tam giác', semester: 1, order: 10040 },
    ],
  },
  {
    id: 'kntt-10-c4',
    grade: 10,
    semester: 1,
    title: 'Chương IV: Vectơ trong mặt phẳng',
    lessons: [
      { id: '10-b7', title: 'Bài 7–9: Các khái niệm vectơ, Tổng hiệu & Tích vectơ với một số', semester: 1, order: 10050 },
      { id: '10-b10', title: 'Bài 10–11: Vectơ trong mặt phẳng tọa độ & Tích vô hướng của hai vectơ', semester: 1, order: 10060 },
    ],
  },
  {
    id: 'kntt-10-c6',
    grade: 10,
    semester: 2,
    title: 'Chương VI: Hàm số, Đồ thị & Tam thức bậc hai',
    lessons: [
      { id: '10-b15', title: 'Bài 15–16: Hàm số, Hàm số bậc hai (Parabol, đỉnh I — không dùng đạo hàm)', semester: 2, order: 10110 },
      { id: '10-b17', title: 'Bài 17–18: Dấu tam thức bậc hai, BPT bậc hai & PT quy về bậc hai', semester: 2, order: 10120 },
    ],
  },
  {
    id: 'kntt-10-c7',
    grade: 10,
    semester: 2,
    title: 'Chương VII–VIII: Phương pháp tọa độ Oxy & Đại số tổ hợp',
    lessons: [
      { id: '10-b19', title: 'Bài 19–22: Phương trình đường thẳng, Đường tròn & Ba đường Conic (Oxy)', semester: 2, order: 10130 },
      { id: '10-b23', title: 'Bài 23–25: Quy tắc đếm, Hoán vị-Chỉnh hợp-Tổ hợp & Nhị thức Newton', semester: 2, order: 10140 },
    ],
  },

  // ============================ TOÁN 11 (KNTT) ===============================
  {
    id: 'kntt-11-c1',
    grade: 11,
    semester: 1,
    title: 'Chương I–II: Hàm số lượng giác, PT lượng giác & Dãy số, CSC, CSN',
    lessons: [
      { id: '11-b1', title: 'Bài 1–4: Góc & Công thức lượng giác, Hàm số & Phương trình lượng giác', semester: 1, order: 11010 },
      { id: '11-b5', title: 'Bài 5–7: Dãy số, Cấp số cộng & Cấp số nhân', semester: 1, order: 11020 },
    ],
  },
  {
    id: 'kntt-11-c4',
    grade: 11,
    semester: 1,
    title: 'Chương IV: Quan hệ song song trong không gian',
    lessons: [
      { id: '11-b10', title: 'Bài 10–12: Đường thẳng & Mặt phẳng trong không gian, Hai đường thẳng song song', semester: 1, order: 11030 },
      { id: '11-b13', title: 'Bài 13–14: Đường thẳng // Mặt phẳng, Hai mặt phẳng song song & Thiết diện', semester: 1, order: 11040 },
    ],
  },
  {
    id: 'kntt-11-c5',
    grade: 11,
    semester: 1,
    title: 'Chương V: Giới hạn & Hàm số liên tục',
    lessons: [
      { id: '11-b15', title: 'Bài 15–17: Giới hạn dãy số, Giới hạn hàm số & Hàm số liên tục', semester: 1, order: 11050 },
    ],
  },
  {
    id: 'kntt-11-c6',
    grade: 11,
    semester: 2,
    title: 'Chương VI: Hàm số mũ và Hàm số lôgarit',
    lessons: [
      { id: '11-b18', title: 'Bài 18–21: Lũy thừa, Lôgarit, Hàm số & PT/BPT mũ - lôgarit', semester: 2, order: 11110 },
    ],
  },
  {
    id: 'kntt-11-c7',
    grade: 11,
    semester: 2,
    title: 'Chương VII: Quan hệ vuông góc trong không gian',
    lessons: [
      { id: '11-b22', title: 'Bài 22–23: Hai đường thẳng vuông góc & Đường thẳng vuông góc mặt phẳng', semester: 2, order: 11120 },
      { id: '11-b25', title: 'Bài 25–27: Hai mặt phẳng vuông góc, Khoảng cách & Thể tích khối đa diện', semester: 2, order: 11130 },
    ],
  },
  {
    id: 'kntt-11-c9',
    grade: 11,
    semester: 2,
    title: 'Chương IX: Đạo hàm',
    lessons: [
      { id: '11-b31', title: 'Bài 31–33: Định nghĩa đạo hàm, Các quy tắc tính đạo hàm & Đạo hàm cấp hai', semester: 2, order: 11140 },
    ],
  },

  // ============================ TOÁN 12 (KNTT) ===============================
  {
    id: 'kntt-12-c1',
    grade: 12,
    semester: 1,
    title: 'Chương I: Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số',
    lessons: [
      { id: '12-b1', title: 'Bài 1: Tính đơn điệu và cực trị của hàm số', semester: 1, order: 12010 },
      { id: '12-b2', title: 'Bài 2: Giá trị lớn nhất và giá trị nhỏ nhất của hàm số', semester: 1, order: 12020 },
      { id: '12-b3', title: 'Bài 3: Đường tiệm cận của đồ thị hàm số', semester: 1, order: 12030 },
      { id: '12-b4', title: 'Bài 4–5: Khảo sát sự biến thiên và vẽ đồ thị hàm số & Ứng dụng thực tế', semester: 1, order: 12040 },
    ],
  },
  {
    id: 'kntt-12-c2',
    grade: 12,
    semester: 1,
    title: 'Chương II: Vectơ và Hệ trục tọa độ trong không gian Oxyz',
    lessons: [
      { id: '12-b6', title: 'Bài 6–8: Vectơ trong không gian & Biểu thức tọa độ Oxyz', semester: 1, order: 12050 },
    ],
  },
  {
    id: 'kntt-12-c4',
    grade: 12,
    semester: 2,
    title: 'Chương IV: Nguyên hàm và Tích phân',
    lessons: [
      { id: '12-b11', title: 'Bài 11–13: Nguyên hàm, Tích phân & Ứng dụng hình học của tích phân', semester: 2, order: 12110 },
    ],
  },
  {
    id: 'kntt-12-c5',
    grade: 12,
    semester: 2,
    title: 'Chương V–VI: Phương trình mặt phẳng, đường thẳng, mặt cầu (Oxyz) & Xác suất có điều kiện',
    lessons: [
      { id: '12-b14', title: 'Bài 14–17: PT mặt phẳng, đường thẳng, mặt cầu trong Oxyz', semester: 2, order: 12120 },
      { id: '12-b18', title: 'Bài 18–19: Xác suất có điều kiện & Công thức xác suất toàn phần, Bayes', semester: 2, order: 12130 },
    ],
  },
];

const CURRICULUM_EN_LABELS: Readonly<Record<string, string>> = {
  // Grade 6
  'kntt-6-c1': 'Ch. I: Natural Numbers',
  '6-b1': 'Lessons 1–5: Sets & Natural Number Operations',
  '6-b6': 'Lessons 6–7: Natural Exponents & Order of Operations',
  'kntt-6-c2': 'Ch. II: Divisibility of Natural Numbers',
  '6-b8': 'Lessons 8–9: Divisibility Rules (2, 3, 5, 9)',
  '6-b10': 'Lessons 10–12: Prime Numbers, GCD & LCM',
  'kntt-6-c3': 'Ch. III: Integers',
  '6-b13': 'Lessons 13–17: Integer Operations & Parentheses Rules',
  'kntt-6-c4': 'Ch. IV–V: Plane Shapes & Symmetry',
  '6-b18': 'Lessons 18–20: Equilateral Triangles, Squares, Perimeter & Area',
  '6-b21': 'Lessons 21–22: Axial & Central Symmetry',
  'kntt-6-c6': 'Ch. VI–VII: Fractions & Decimals',
  '6-b23': 'Lessons 23–27: Fractions & Operations',
  '6-b28': 'Lessons 28–31: Decimals, Ratios & Percentages',
  'kntt-6-c8': 'Ch. VIII: Basic Geometry',
  '6-b32': 'Lessons 32–34: Points, Lines, Rays, Segments & Midpoints',
  '6-b36': 'Lessons 36–37: Angles & Angle Measure',
  // Grade 7
  'kntt-7-c1': 'Ch. I: Rational Numbers',
  '7-b1': 'Lessons 1–2: Rational Numbers & Operations',
  '7-b3': 'Lessons 3–4: Rational Powers & Transposition',
  'kntt-7-c2': 'Ch. II: Real Numbers',
  '7-b5': 'Lessons 5–6: Irrational Numbers & Square Roots',
  '7-b7': 'Lesson 7: Real Numbers & Absolute Value',
  'kntt-7-c3': 'Ch. III: Angles & Parallel Lines',
  '7-b8': 'Lesson 8: Special Angle Pairs & Angle Bisectors',
  '7-b9': 'Lesson 9: Parallel Lines & Criteria',
  '7-b10': 'Lessons 10–11: Euclid Postulate & Parallel Properties',
  'kntt-7-c4': 'Ch. IV: Congruent Triangles',
  '7-b12': 'Lesson 12: Angle Sum of a Triangle',
  '7-b13': 'Lesson 13: Congruent Triangles — SSS',
  '7-b14': 'Lesson 14: Congruence Criteria — SAS & ASA',
  '7-b15': 'Lesson 15: Right Triangle Congruence',
  '7-b16': 'Lesson 16: Isosceles Triangles & Perpendicular Bisectors',
  'kntt-7-c6': 'Ch. VI–VII: Proportions & Single-Variable Polynomials',
  '7-b20': 'Lessons 20–23: Proportions & Direct/Inverse Variation',
  '7-b24': 'Lessons 24–28: Algebraic Expressions & Polynomials',
  'kntt-7-c9': 'Ch. IX: Triangle Inequalities & Concurrency',
  '7-b31': 'Lessons 31–32: Angle–Side Relations & Oblique Segments',
  '7-b33': 'Lesson 33: Triangle Inequality',
  '7-b34': 'Lessons 34–35: Concurrency of Medians, Bisectors & Altitudes',
  // Grade 8
  'kntt-8-c1': 'Ch. I–II: Polynomials & Algebraic Identities',
  '8-b1': 'Lessons 1–5: Monomials, Polynomials & Operations',
  '8-b6': 'Lessons 6–8: 7 Notable Algebraic Identities',
  '8-b9': 'Lesson 9: Factoring Polynomials',
  'kntt-8-c3': 'Ch. III: Quadrilaterals',
  '8-b10': 'Lesson 10: Quadrilaterals (Angle Sum = 360°)',
  '8-b11': 'Lesson 11: Isosceles Trapezoids',
  '8-b12': 'Lesson 12: Parallelograms',
  '8-b13': 'Lesson 13: Rectangles (Median to Hypotenuse)',
  '8-b14': 'Lesson 14: Rhombuses & Squares',
  'kntt-8-c4': 'Ch. IV: Thales Theorem',
  '8-b15': 'Lesson 15: Thales Theorem in Triangles',
  '8-b16': 'Lesson 16: Midsegment of a Triangle',
  '8-b17': 'Lesson 17: Angle Bisector Theorem',
  'kntt-8-c6': 'Ch. VI–VII: Rational Expressions & Linear Functions',
  '8-b21': 'Lessons 21–24: Rational Expressions & Operations',
  '8-b25': 'Lessons 25–26: Linear Equations & Word Problems',
  '8-b27': 'Lessons 27–29: Functions, Linear Functions & Slope',
  'kntt-8-c9': 'Ch. IX: Similar Triangles & Pythagorean Theorem',
  '8-b33': 'Lessons 33–34: Similar Triangles (SSS, SAS, AA)',
  '8-b35': 'Lesson 35: Pythagorean Theorem & Applications',
  '8-b36': 'Lesson 36: Right Triangle Similarity',
  // Grade 9
  'kntt-9-c1': 'Ch. I–II: Linear Systems & Inequalities',
  '9-b1': 'Lessons 1–3: Systems of Two Linear Equations',
  '9-b4': 'Lessons 4–6: Equations Reducible to Linear & Inequalities',
  'kntt-9-c3': 'Ch. III: Square Roots & Cube Roots',
  '9-b7': 'Lessons 7–10: Radicals, Simplification & Cube Roots',
  'kntt-9-c4': 'Ch. IV: Right Triangle Trigonometry',
  '9-b11': 'Lesson 11: Trigonometric Ratios (sin, cos, tan, cot)',
  '9-b12': 'Lesson 12: Side–Angle Relations in Right Triangles',
  'kntt-9-c5': 'Ch. V: Circles',
  '9-b13': 'Lessons 13–14: Circles, Arcs & Chords',
  '9-b15': 'Lesson 15: Arc Length & Sector Area',
  '9-b16': 'Lessons 16–17: Relative Positions & Tangents',
  'kntt-9-c6': 'Ch. VI: Quadratic Functions & Equations',
  '9-b18': 'Lesson 18: Quadratic Function y = ax² (a ≠ 0)',
  '9-b19': 'Lesson 19: Quadratic Equations & Discriminant Δ, Δ′',
  '9-b20': 'Lessons 20–21: Vieta Formulas & Applications',
  'kntt-9-c9': 'Ch. IX: Circumcircles, Incircles & Cyclic Quadrilaterals',
  '9-b27': 'Lesson 27: Inscribed Angles',
  '9-b28': 'Lesson 28: Circumscribed & Inscribed Circles of Triangles',
  '9-b29': 'Lesson 29: Cyclic Quadrilaterals',
  '9-b30': 'Lessons 30–32: Regular Polygons, Cylinders, Cones & Spheres',
  // Grade 10
  'kntt-10-c1': 'Ch. I–II: Logic, Sets & Linear Inequalities',
  '10-b1': 'Lessons 1–2: Propositions, Sets & Set Operations',
  '10-b3': 'Lessons 3–4: Linear Inequalities in Two Variables',
  'kntt-10-c3': 'Ch. III: Triangle Trigonometry',
  '10-b5': 'Lesson 5: Trig Values from 0° to 180°',
  '10-b6': 'Lesson 6: Law of Cosines, Law of Sines & Triangle Area',
  'kntt-10-c4': 'Ch. IV: Vectors in the Plane',
  '10-b7': 'Lessons 7–9: Vectors, Sum/Difference & Scalar Multiplication',
  '10-b10': 'Lessons 10–11: Coordinate Vectors & Dot Product',
  'kntt-10-c6': 'Ch. VI: Functions, Graphs & Quadratics',
  '10-b15': 'Lessons 15–16: Quadratic Functions & Parabola Vertex (No Calculus)',
  '10-b17': 'Lessons 17–18: Quadratic Sign & Quadratic Inequalities',
  'kntt-10-c7': 'Ch. VII–VIII: Analytic Geometry (Oxy) & Combinatorics',
  '10-b19': 'Lessons 19–22: Lines, Circles & Conic Sections (Oxy)',
  '10-b23': 'Lessons 23–25: Counting, Permutations, Combinations & Binomial Theorem',
  // Grade 11
  'kntt-11-c1': 'Ch. I–II: Trig Functions, Equations & Sequences',
  '11-b1': 'Lessons 1–4: Trig Identities, Functions & Equations',
  '11-b5': 'Lessons 5–7: Sequences, Arithmetic & Geometric Progressions',
  'kntt-11-c4': 'Ch. IV: Parallelism in 3D Space',
  '11-b10': 'Lessons 10–12: Lines & Planes in Space, Parallel Lines',
  '11-b13': 'Lessons 13–14: Parallel Planes & Cross-Sections',
  'kntt-11-c5': 'Ch. V: Limits & Continuity',
  '11-b15': 'Lessons 15–17: Sequence Limits, Function Limits & Continuity',
  'kntt-11-c6': 'Ch. VI: Exponential & Logarithmic Functions',
  '11-b18': 'Lessons 18–21: Exponents, Logarithms & Exp/Log Equations',
  'kntt-11-c7': 'Ch. VII: Perpendicularity in 3D Space',
  '11-b22': 'Lessons 22–23: Perpendicular Lines & Line–Plane Perpendicularity',
  '11-b25': 'Lessons 25–27: Perpendicular Planes, Distances & Volumes',
  'kntt-11-c9': 'Ch. IX: Derivatives',
  '11-b31': 'Lessons 31–33: Derivative Definition, Rules & Second Derivative',
  // Grade 12
  'kntt-12-c1': 'Ch. I: Applications of Derivatives & Curve Sketching',
  '12-b1': 'Lesson 1: Monotonicity & Local Extrema',
  '12-b2': 'Lesson 2: Global Maxima & Minima',
  '12-b3': 'Lesson 3: Asymptotes of Graphs',
  '12-b4': 'Lessons 4–5: Curve Sketching & Optimization Applications',
  'kntt-12-c2': 'Ch. II: 3D Vectors & Oxyz Coordinates',
  '12-b6': 'Lessons 6–8: 3D Vectors & Coordinate Formulas in Oxyz',
  'kntt-12-c4': 'Ch. IV: Antiderivatives & Integrals',
  '12-b11': 'Lessons 11–13: Antiderivatives, Definite Integrals & Area/Volume',
  'kntt-12-c5': 'Ch. V–VI: Oxyz Planes/Lines/Spheres & Conditional Probability',
  '12-b14': 'Lessons 14–17: Equations of Planes, Lines & Spheres in Oxyz',
  '12-b18': 'Lessons 18–19: Conditional Probability, Total Probability & Bayes Theorem',
};

export function getCurriculumLabel(
  id: string | undefined,
  viLabel: string,
  locale: Locale = getLocale(),
): string {
  if (locale === 'en' && id && CURRICULUM_EN_LABELS[id]) {
    return CURRICULUM_EN_LABELS[id]!;
  }
  return viLabel;
}

export function getChaptersForGrade(grade: CurriculumGrade): KnttChapter[] {
  return KNTT_CATALOG.filter((c) => c.grade === grade);
}

export function findLessonById(lessonId?: string): { chapter: KnttChapter; lesson: KnttLesson } | null {
  if (!lessonId) return null;
  for (const ch of KNTT_CATALOG) {
    const found = ch.lessons.find((l) => l.id === lessonId);
    if (found) return { chapter: ch, lesson: found };
  }
  return null;
}

/** Resolve the exact maximum allowed chronological order for a CurriculumScope */
export function resolveMaxOrder(scope: CurriculumScope): number {
  if (scope.lessonId) {
    const found = findLessonById(scope.lessonId);
    if (found) return found.lesson.order;
  }
  if (scope.chapterId) {
    const ch = KNTT_CATALOG.find((c) => c.id === scope.chapterId);
    if (ch && ch.lessons.length > 0) {
      return ch.lessons[ch.lessons.length - 1]!.order;
    }
  }
  // Fallback from grade + semester
  const gradeChapters = KNTT_CATALOG.filter(
    (c) =>
      c.grade === scope.grade &&
      (scope.semester === 'full' || c.semester <= scope.semester),
  );
  if (gradeChapters.length > 0) {
    const lastCh = gradeChapters[gradeChapters.length - 1]!;
    return lastCh.lessons[lastCh.lessons.length - 1]!.order;
  }
  return scope.grade * 1000 + (scope.semester === 1 ? 100 : 999);
}

/**
 * Fine-grained Forbidden Concepts Map keyed by exact KNTT 2026 lesson order!
 * If a concept's `introducedOrder > resolveMaxOrder(scope)`, using it is a VIOLATION!
 */
interface GuardRule {
  introducedOrder: number;
  label: string;
  patterns: RegExp[];
}

const GUARD_RULES: readonly GuardRule[] = [
  {
    introducedOrder: 7090,
    label: 'Tam giác bằng nhau (Toán 7 · Bài 13+)',
    patterns: [/tam\s*giác\s*bằng\s*nhau/i, /\(c\.c\.c\)|\(c\.g\.c\)|\(g\.c\.g\)/i],
  },
  {
    introducedOrder: 7120,
    label: 'Tam giác cân / Đường trung trực (Toán 7 · Bài 16)',
    patterns: [/tam\s*giác\s*cân/i, /đường\s*trung\s*trực/i],
  },
  {
    introducedOrder: 7180,
    label: 'Bất đẳng thức tam giác (Toán 7 HK2 · Bài 33)',
    patterns: [/bất\s*đẳng\s*thức\s*tam\s*giác/i],
  },
  {
    introducedOrder: 8020,
    label: 'Hằng đẳng thức đáng nhớ (Toán 8 HK1 · Bài 6)',
    patterns: [/hằng\s*đẳng\s*thức/i],
  },
  {
    introducedOrder: 8060,
    label: 'Hình bình hành (Toán 8 HK1 · Bài 12)',
    patterns: [/hình\s*bình\s*hành/i],
  },
  {
    introducedOrder: 8070,
    label: 'Hình chữ nhật / Trung tuyến ứng cạnh huyền (Toán 8 HK1 · Bài 13)',
    patterns: [/hình\s*chữ\s*nhật/i, /trung\s*tuyến\s*ứng\s*với\s*cạnh\s*huyền/i],
  },
  {
    introducedOrder: 8080,
    label: 'Hình thoi / Hình vuông (Toán 8 HK1 · Bài 14)',
    patterns: [/hình\s*thoi/i],
  },
  {
    introducedOrder: 8090,
    label: 'Định lí Thalès (Toán 8 HK1 · Bài 15)',
    patterns: [/ta-?l[eéè]t|thal[eè]s/i],
  },
  {
    introducedOrder: 8100,
    label: 'Đường trung bình của tam giác (Toán 8 HK1 · Bài 16)',
    patterns: [/đường\s*trung\s*bình/i],
  },
  {
    introducedOrder: 8170,
    label: 'Tam giác đồng dạng (Toán 8 HK2 · Bài 33)',
    patterns: [/đồng\s*dạng|\\sim/i],
  },
  {
    introducedOrder: 8180,
    label: 'Định lí Pythagore (Toán 8 HK2 · Bài 35)',
    patterns: [/py-?ta-?go|pythagor/i],
  },
  {
    introducedOrder: 9040,
    label: 'Tỉ số lượng giác sin, cos, tan, cot (Toán 9 HK1 · Bài 11)',
    patterns: [/\\sin|\\cos|\\tan|\\cot|tỉ\s*số\s*lượng\s*giác/i],
  },
  {
    introducedOrder: 9120,
    label: 'Biệt thức Δ / Công thức nghiệm PT bậc hai (Toán 9 HK2 · Bài 19)',
    patterns: [/\\Delta|biệt\s*thức|công\s*thức\s*nghiệm/i],
  },
  {
    introducedOrder: 9130,
    label: 'Định lí Viète (Toán 9 HK2 · Bài 20)',
    patterns: [/vi-?[eéè]t/i],
  },
  {
    introducedOrder: 9160,
    label: 'Tứ giác nội tiếp (Toán 9 HK2 · Bài 29)',
    patterns: [/tứ\s*giác\s*nội\s*tiếp/i],
  },
  {
    introducedOrder: 10040,
    label: 'Định lí Côsin / Định lí Sin (Toán 10 HK1 · Bài 6)',
    patterns: [/định\s*l[íý]\s*(côsin|cosin|sin)/i],
  },
  {
    introducedOrder: 10050,
    label: 'Vectơ / Tích vô hướng (Toán 10 HK1 · Bài 7+)',
    patterns: [/\\overrightarrow|\\vec\{|vectơ|tích\s*vô\s*hướng/i],
  },
  {
    introducedOrder: 11050,
    label: 'Giới hạn lim (Toán 11 HK1 · Bài 15)',
    patterns: [/\\lim\b|giới\s*hạn/i],
  },
  {
    introducedOrder: 11140,
    label: 'Đạo hàm y′ (Toán 11 HK2 · Bài 31)',
    patterns: [/đạo\s*hàm|y'\s*=|f'\s*\(/i],
  },
  {
    introducedOrder: 12010,
    label: 'Khảo sát hàm số bằng đạo hàm / Cực trị / Tiệm cận (Toán 12 HK1)',
    patterns: [/bảng\s*biến\s*thiên|tiệm\s*cận/i],
  },
  {
    introducedOrder: 12050,
    label: 'Hệ trục tọa độ Oxyz (Toán 12 HK1 · Chương II)',
    patterns: [/\bOxyz\b|tọa\s*độ\s*trong\s*không\s*gian/i],
  },
  {
    introducedOrder: 12110,
    label: 'Nguyên hàm / Tích phân (Toán 12 HK2 · Chương IV)',
    patterns: [/\\int\b|nguyên\s*hàm|tích\s*phân/i],
  },
];

/**
 * Automatically detect the most likely Vietnamese KNTT 2026 Grade, Semester & Chapter
 * from a math problem statement.
 */
export function detectCurriculumScope(problemText: string): CurriculumScope {
  const s = problemText.toLowerCase();

  if (/\bint\b|tích\s*phân|nguyên\s*hàm/i.test(s)) {
    return { grade: 12, semester: 2, chapter: 'Nguyên hàm và Tích phân', chapterId: 'kntt-12-c4', autoDetected: true };
  }
  if (/oxyz|mặt\s*cầu|mặt\s*phẳng\s*\([pqr]\)|vectơ\s*pháp\s*tuyến/i.test(s)) {
    return { grade: 12, semester: 2, chapter: 'Phương pháp tọa độ Oxyz', chapterId: 'kntt-12-c5', autoDetected: true };
  }
  if (/khảo\s*sát|cực\s*đại|cực\s*tiểu|tiệm\s*cận|đồng\s*biến.*x\^3|y\s*=\s*.*x\^3|y\s*=\s*.*x\^4/i.test(s)) {
    return { grade: 12, semester: 1, chapter: 'Ứng dụng đạo hàm & Khảo sát hàm số', chapterId: 'kntt-12-c1', lessonId: '12-b4', lessonTitle: 'Bài 4–5: Khảo sát sự biến thiên và vẽ đồ thị hàm số', autoDetected: true };
  }
  if (/hình\s*chóp|lăng\s*trụ|thiết\s*diện|sa\s*⊥|vuông\s*góc\s*với\s*mặt\s*phẳng/i.test(s)) {
    return { grade: 11, semester: 2, chapter: 'Quan hệ vuông góc trong không gian', chapterId: 'kntt-11-c7', lessonId: '11-b22', lessonTitle: 'Bài 22–23: Đường thẳng vuông góc mặt phẳng', autoDetected: true };
  }
  if (/log_|\\log|lôgarit|hàm\s*số\s*mũ|đạo\s*hàm|giới\s*hạn|\\lim/i.test(s)) {
    return { grade: 11, semester: 2, chapter: 'Mũ, Lôgarit & Đạo hàm', chapterId: 'kntt-11-c9', autoDetected: true };
  }
  if (/vectơ|\\overrightarrow|tích\s*vô\s*hướng|tam\s*thức\s*bậc\s*hai|hệ\s*bất\s*phương\s*trình/i.test(s)) {
    return { grade: 10, semester: 1, chapter: 'Vectơ & Đại số 10', chapterId: 'kntt-10-c4', autoDetected: true };
  }
  if (/tứ\s*giác\s*nội\s*tiếp|đường\s*tròn\s*ngoại\s*tiếp|tiếp\s*tuyến|góc\s*nội\s*tiếp/i.test(s)) {
    return { grade: 9, semester: 2, chapter: 'Đường tròn & Tứ giác nội tiếp', chapterId: 'kntt-9-c9', lessonId: '9-b29', lessonTitle: 'Bài 29: Tứ giác nội tiếp (chuẩn GDPT 2018)', autoDetected: true };
  }
  if (/vi-?[eéè]t|bậc\s*hai|x\^2.*=\s*0|x².*=\s*0|hệ\s*phương\s*trình/i.test(s)) {
    return { grade: 9, semester: 2, chapter: 'Phương trình bậc hai một ẩn', chapterId: 'kntt-9-c6', lessonId: '9-b19', lessonTitle: 'Bài 19: Phương trình bậc hai một ẩn', autoDetected: true };
  }
  if (/đồng\s*dạng|pytago|pythagor|ta-?l[eéè]t|thal[eè]s|hình\s*bình\s*hành|hình\s*chữ\s*nhật|hình\s*thoi|hằng\s*đẳng\s*thức/i.test(s)) {
    return { grade: 8, semester: 1, chapter: 'Tứ giác & Định lí Thalès', chapterId: 'kntt-8-c3', autoDetected: true };
  }
  if (/tam\s*giác\s*bằng\s*nhau|trung\s*điểm|tia\s*phân\s*giác|tam\s*giác\s*cân|kề\s*bù|đối\s*đỉnh/i.test(s)) {
    return { grade: 7, semester: 1, chapter: 'Tam giác bằng nhau', chapterId: 'kntt-7-c4', lessonId: '7-b15', lessonTitle: 'Bài 15: Các trường hợp bằng nhau của tam giác vuông', autoDetected: true };
  }
  if (/ước\s*chung|bội\s*chung|số\s*nguyên\s*tố|phân\s*số|chia\s*hết/i.test(s)) {
    return { grade: 6, semester: 1, chapter: 'Số tự nhiên & Tính chia hết', chapterId: 'kntt-6-c2', autoDetected: true };
  }

  return { grade: 9, semester: 'full', chapter: 'Tổng hợp Toán phổ thông', autoDetected: true };
}

/**
 * Generates strict KNTT 2026 curriculum constraints injected directly into the AI system prompt.
 */
export function buildCurriculumPromptConstraints(
  scope: CurriculumScope,
  locale: Locale = getLocale(),
): string {
  const maxOrder = resolveMaxOrder(scope);
  const allowedLessons: string[] = [];
  const forbiddenLabels: string[] = [];

  for (const ch of KNTT_CATALOG) {
    for (const l of ch.lessons) {
      if (ch.grade === scope.grade && l.order <= maxOrder) {
        const title = getCurriculumLabel(l.id, l.title, locale);
        allowedLessons.push(
          locale === 'en' ? `- Grade ${ch.grade}: ${title}` : `- Lớp ${ch.grade}: ${title}`,
        );
      }
    }
  }
  for (const rule of GUARD_RULES) {
    if (rule.introducedOrder > maxOrder) {
      forbiddenLabels.push(rule.label);
    }
  }

  if (locale === 'en') {
    const semLabel =
      scope.semester === 1
        ? 'Semester 1'
        : scope.semester === 2
          ? 'Semester 2'
          : 'Full Year';
    const lessonLabel = scope.lessonId
      ? getCurriculumLabel(scope.lessonId, scope.lessonTitle ?? '', 'en')
      : scope.lessonTitle;
    const chapterLabel = scope.chapterId
      ? getCurriculumLabel(scope.chapterId, scope.chapter, 'en')
      : scope.chapter;
    const lessonLine = lessonLabel
      ? `LOCKED LESSON: ${lessonLabel}`
      : `LOCKED CHAPTER: ${chapterLabel || semLabel}`;
    return [
      `STRICT CURRICULUM SCOPE CONSTRAINT:`,
      `- Target Grade: GRADE ${scope.grade} — ${semLabel}.`,
      `- ${lessonLine}.`,
      `- ONLY use theorems and methods from this topic or earlier:`,
      ...(allowedLessons.length > 0
        ? allowedLessons.slice(-8)
        : [`- Only standard Grade ${scope.grade} (or lower) mathematics.`]),
      forbiddenLabels.length > 0
        ? `- STRICTLY FORBIDDEN advanced topics (do NOT use): ${forbiddenLabels.join('; ')}.`
        : '- Standard high school mathematics is permitted.',
      scope.grade === 9
        ? '- GRADE 9 NOTE: For proving a quadrilateral is cyclic, prefer showing all 4 vertices are equidistant from a single center (e.g., two right triangles sharing a common hypotenuse -> midpoint of hypotenuse is the circumcenter).'
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const semLabel =
    scope.semester === 1
      ? 'Học kỳ 1 (HK1)'
      : scope.semester === 2
        ? 'Học kỳ 2 (HK2)'
        : 'Cả năm';
  const lessonLine = scope.lessonTitle
    ? `BÀI HỌC HIỆN TẠI ĐANG KHÓA: ${scope.lessonTitle} (SGK Kết nối tri thức 2026)`
    : `CHƯƠNG ĐANG KHÓA: ${scope.chapter || semLabel}`;

  return [
    `RÀNG BUỘC CHƯƠNG TRÌNH BẮT BUỘC — SGK TOÁN KẾT NỐI TRI THỨC 2026 (GDPT 2018):`,
    `- Lớp đang dạy: TOÁN LỚP ${scope.grade} — ${semLabel}.`,
    `- ${lessonLine}.`,
    `- CHỈ ĐƯỢC PHÉP sử dụng kiến thức từ bài học này TRỞ VỀ TRƯỚC:`,
    ...(allowedLessons.length > 0 ? allowedLessons.slice(-8) : [`- Chỉ kiến thức chuẩn Toán lớp ${scope.grade} trở xuống.`]),
    forbiddenLabels.length > 0
      ? `- TUYỆT ĐỐI CẤM sử dụng các kiến thức chưa học sau đây: ${forbiddenLabels.join('; ')}.`
      : '- Được dùng đầy đủ kiến thức Toán THPT theo chuẩn GDPT 2018.',
    scope.grade === 9
      ? '- LƯU Ý GDPT 2018 TOÁN 9: Khi chứng minh tứ giác nội tiếp, ưu tiên phương pháp 4 đỉnh cách đều 1 tâm (2 tam giác vuông chung cạnh huyền -> tâm là trung điểm cạnh huyền).'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Post-generation static compliance verifier: scans every solution step against the locked
 * KNTT 2026 lesson's exact chronological order!
 */
export function validateCurriculumCompliance(
  script: LessonScript,
  scope: CurriculumScope = script.curriculum,
  locale: Locale = getLocale(),
): CurriculumViolation[] {
  const maxOrder = resolveMaxOrder(scope);
  const violations: CurriculumViolation[] = [];
  const seen = new Set<string>();

  const checkText = (text: string, stepIndex: number) => {
    for (const rule of GUARD_RULES) {
      if (rule.introducedOrder <= maxOrder) continue;
      if (rule.patterns.some((rx) => rx.test(text))) {
        const key = `${stepIndex}|${rule.label}`;
        if (!seen.has(key)) {
          seen.add(key);
          violations.push({
            stepIndex,
            term: rule.label,
            reason:
              locale === 'en'
                ? scope.lessonTitle
                  ? `beyond locked scope (${getCurriculumLabel(scope.lessonId, scope.lessonTitle, 'en').split(':')[0]})`
                  : 'exceeds locked curriculum scope'
                : scope.lessonTitle
                  ? `chưa học tới — vượt ${scope.lessonTitle.split(':')[0]}`
                  : 'vượt phạm vi chương trình đã khóa',
          });
        }
      }
    }
  };

  for (const level of ['weak', 'standard', 'advanced'] as const) {
    const steps = script.levels[level] ?? [];
    steps.forEach((step, idx) => {
      checkText(`${step.title} ${step.latex} ${step.narration ?? ''}`, idx);
    });
  }

  return violations;
}

export function formatCurriculumBadge(
  scope: CurriculumScope,
  locale: Locale = getLocale(),
): string {
  if (locale === 'en') {
    const sem =
      scope.semester === 1 ? 'Sem 1' : scope.semester === 2 ? 'Sem 2' : 'Full Year';
    if (scope.lessonTitle) {
      const enLesson = getCurriculumLabel(scope.lessonId, scope.lessonTitle, 'en');
      return `Grade ${scope.grade} Math · ${enLesson}`;
    }
    const enChapter = scope.chapter
      ? getCurriculumLabel(scope.chapterId, scope.chapter, 'en')
      : '';
    return `Grade ${scope.grade} Math · ${sem}${enChapter ? ` · ${enChapter}` : ''}`;
  }
  const sem =
    scope.semester === 1 ? 'HK1' : scope.semester === 2 ? 'HK2' : 'Cả năm';
  if (scope.lessonTitle) {
    return `KNTT Toán ${scope.grade} · ${scope.lessonTitle}`;
  }
  return `KNTT Toán ${scope.grade} · ${sem}${scope.chapter ? ` · ${scope.chapter}` : ''}`;
}
