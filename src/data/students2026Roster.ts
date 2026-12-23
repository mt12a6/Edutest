// Tự động sinh từ danh sách gốc 358 học sinh — Trường TH và THCS Nguyễn Văn Trỗi (Năm học 2026-2027)
// Nguồn dữ liệu duy nhất (Single Source of Truth) khóa theo SBD 4 chữ số.
// TUYỆT ĐỐI KHÔNG chỉnh sửa thủ công từng dòng hoặc xóa dữ liệu giáo viên/admin.

import type { UserProfile } from '../types';

export const OFFICIAL_ROSTER_VERSION = '2026-2027-v1-358';
export const OFFICIAL_SCHOOL_NAME = 'Trường TH và THCS Nguyễn Văn Trỗi';
export const OFFICIAL_SCHOOL_YEAR = '2026-2027';
export const OFFICIAL_STUDENT_COUNT = 358;

export interface RosterStudentRecord {
  sbd: string;
  username: string;
  password: string;
  fullName: string;
  className: string;
  grade: string;
  stt: number;
  studentCode: string;
  plickersLabel: string;
}

export interface OfficialClassInfo {
  id: string;
  name: string;
  grade: string;
  studentCount: number;
}

export interface RosterVerificationReport {
  version: string;
  totalStudents: number;
  expectedStudents: number;
  uniqueSbdCount: number;
  duplicateSbds: string[];
  classCounts: Record<string, number>;
  isValid: boolean;
}

export const OFFICIAL_CLASS_LIST: OfficialClassInfo[] = [
  {
    "id": "6A",
    "name": "6A",
    "grade": "6",
    "studentCount": 30
  },
  {
    "id": "6B",
    "name": "6B",
    "grade": "6",
    "studentCount": 32
  },
  {
    "id": "6C",
    "name": "6C",
    "grade": "6",
    "studentCount": 32
  },
  {
    "id": "7A",
    "name": "7A",
    "grade": "7",
    "studentCount": 41
  },
  {
    "id": "7B",
    "name": "7B",
    "grade": "7",
    "studentCount": 41
  },
  {
    "id": "8A",
    "name": "8A",
    "grade": "8",
    "studentCount": 35
  },
  {
    "id": "8B",
    "name": "8B",
    "grade": "8",
    "studentCount": 32
  },
  {
    "id": "8C",
    "name": "8C",
    "grade": "8",
    "studentCount": 31
  },
  {
    "id": "9A",
    "name": "9A",
    "grade": "9",
    "studentCount": 29
  },
  {
    "id": "9B",
    "name": "9B",
    "grade": "9",
    "studentCount": 28
  },
  {
    "id": "9C",
    "name": "9C",
    "grade": "9",
    "studentCount": 27
  }
];

export const STUDENTS_2026_ROSTER: RosterStudentRecord[] = [
  {
    "sbd": "6101",
    "username": "6101",
    "password": "6101",
    "fullName": "H An li Niê",
    "className": "6A",
    "grade": "6",
    "stt": 1,
    "studentCode": "66654506-00-2456",
    "plickersLabel": "6101 - H An li Niê (6A)"
  },
  {
    "sbd": "6102",
    "username": "6102",
    "password": "6102",
    "fullName": "Nguyễn Văn An",
    "className": "6A",
    "grade": "6",
    "stt": 2,
    "studentCode": "66654506-00-2468",
    "plickersLabel": "6102 - Nguyễn Văn An (6A)"
  },
  {
    "sbd": "6103",
    "username": "6103",
    "password": "6103",
    "fullName": "Lê Ngọc Diệu Anh",
    "className": "6A",
    "grade": "6",
    "stt": 3,
    "studentCode": "66654506-00-2462",
    "plickersLabel": "6103 - Lê Ngọc Diệu Anh (6A)"
  },
  {
    "sbd": "6104",
    "username": "6104",
    "password": "6104",
    "fullName": "H’Bảo Linh Ayŭn",
    "className": "6A",
    "grade": "6",
    "stt": 4,
    "studentCode": "66654506-00-2461",
    "plickersLabel": "6104 - H’Bảo Linh Ayŭn (6A)"
  },
  {
    "sbd": "6105",
    "username": "6105",
    "password": "6105",
    "fullName": "H Bê Ni Byă",
    "className": "6A",
    "grade": "6",
    "stt": 5,
    "studentCode": "66654506-00-2457",
    "plickersLabel": "6105 - H Bê Ni Byă (6A)"
  },
  {
    "sbd": "6106",
    "username": "6106",
    "password": "6106",
    "fullName": "Y Bình Niê",
    "className": "6A",
    "grade": "6",
    "stt": 6,
    "studentCode": "66654506-00-2472",
    "plickersLabel": "6106 - Y Bình Niê (6A)"
  },
  {
    "sbd": "6107",
    "username": "6107",
    "password": "6107",
    "fullName": "Y Căng Hmăng Liêng",
    "className": "6A",
    "grade": "6",
    "stt": 7,
    "studentCode": "66654506-00-2473",
    "plickersLabel": "6107 - Y Căng Hmăng Liêng (6A)"
  },
  {
    "sbd": "6108",
    "username": "6108",
    "password": "6108",
    "fullName": "Y Chuân Ê ban",
    "className": "6A",
    "grade": "6",
    "stt": 8,
    "studentCode": "66654506-00-2474",
    "plickersLabel": "6108 - Y Chuân Ê ban (6A)"
  },
  {
    "sbd": "6109",
    "username": "6109",
    "password": "6109",
    "fullName": "Y Da hao Niê",
    "className": "6A",
    "grade": "6",
    "stt": 9,
    "studentCode": "66654506-00-2475",
    "plickersLabel": "6109 - Y Da hao Niê (6A)"
  },
  {
    "sbd": "6110",
    "username": "6110",
    "password": "6110",
    "fullName": "Y Dulian Niê",
    "className": "6A",
    "grade": "6",
    "stt": 10,
    "studentCode": "66654506-00-2476",
    "plickersLabel": "6110 - Y Dulian Niê (6A)"
  },
  {
    "sbd": "6111",
    "username": "6111",
    "password": "6111",
    "fullName": "Y Đê Nai Niê",
    "className": "6A",
    "grade": "6",
    "stt": 11,
    "studentCode": "66654506-00-2477",
    "plickersLabel": "6111 - Y Đê Nai Niê (6A)"
  },
  {
    "sbd": "6112",
    "username": "6112",
    "password": "6112",
    "fullName": "Y Gia Phi Niê",
    "className": "6A",
    "grade": "6",
    "stt": 12,
    "studentCode": "66654506-00-2478",
    "plickersLabel": "6112 - Y Gia Phi Niê (6A)"
  },
  {
    "sbd": "6113",
    "username": "6113",
    "password": "6113",
    "fullName": "H Hjun Ayũn",
    "className": "6A",
    "grade": "6",
    "stt": 13,
    "studentCode": "66654506-00-2458",
    "plickersLabel": "6113 - H Hjun Ayũn (6A)"
  },
  {
    "sbd": "6114",
    "username": "6114",
    "password": "6114",
    "fullName": "Ngô Thái Gia Huy",
    "className": "6A",
    "grade": "6",
    "stt": 14,
    "studentCode": "66654506-00-2465",
    "plickersLabel": "6114 - Ngô Thái Gia Huy (6A)"
  },
  {
    "sbd": "6115",
    "username": "6115",
    "password": "6115",
    "fullName": "Nguyễn Văn Gia Huy",
    "className": "6A",
    "grade": "6",
    "stt": 15,
    "studentCode": "66654506-00-2469",
    "plickersLabel": "6115 - Nguyễn Văn Gia Huy (6A)"
  },
  {
    "sbd": "6116",
    "username": "6116",
    "password": "6116",
    "fullName": "H Linh Nga Niê",
    "className": "6A",
    "grade": "6",
    "stt": 16,
    "studentCode": "66654506-00-2459",
    "plickersLabel": "6116 - H Linh Nga Niê (6A)"
  },
  {
    "sbd": "6117",
    "username": "6117",
    "password": "6117",
    "fullName": "Y Nam Ka",
    "className": "6A",
    "grade": "6",
    "stt": 17,
    "studentCode": "66654506-00-2479",
    "plickersLabel": "6117 - Y Nam Ka (6A)"
  },
  {
    "sbd": "6118",
    "username": "6118",
    "password": "6118",
    "fullName": "Nguyễn Thị Thanh Nhàn",
    "className": "6A",
    "grade": "6",
    "stt": 18,
    "studentCode": "66654506-00-2467",
    "plickersLabel": "6118 - Nguyễn Thị Thanh Nhàn (6A)"
  },
  {
    "sbd": "6119",
    "username": "6119",
    "password": "6119",
    "fullName": "Nguyễn Văn Nhất",
    "className": "6A",
    "grade": "6",
    "stt": 19,
    "studentCode": "66654506-00-2549",
    "plickersLabel": "6119 - Nguyễn Văn Nhất (6A)"
  },
  {
    "sbd": "6120",
    "username": "6120",
    "password": "6120",
    "fullName": "Y Phil Niê",
    "className": "6A",
    "grade": "6",
    "stt": 20,
    "studentCode": "66654506-00-2480",
    "plickersLabel": "6120 - Y Phil Niê (6A)"
  },
  {
    "sbd": "6121",
    "username": "6121",
    "password": "6121",
    "fullName": "Dương Diễm Phương",
    "className": "6A",
    "grade": "6",
    "stt": 21,
    "studentCode": "66654506-00-2455",
    "plickersLabel": "6121 - Dương Diễm Phương (6A)"
  },
  {
    "sbd": "6122",
    "username": "6122",
    "password": "6122",
    "fullName": "Y Rô zic Niê",
    "className": "6A",
    "grade": "6",
    "stt": 22,
    "studentCode": "66654506-00-2481",
    "plickersLabel": "6122 - Y Rô zic Niê (6A)"
  },
  {
    "sbd": "6123",
    "username": "6123",
    "password": "6123",
    "fullName": "Nguyễn Đình Sang",
    "className": "6A",
    "grade": "6",
    "stt": 23,
    "studentCode": "66654506-00-2466",
    "plickersLabel": "6123 - Nguyễn Đình Sang (6A)"
  },
  {
    "sbd": "6124",
    "username": "6124",
    "password": "6124",
    "fullName": "Y Sơ kot Ayŭn",
    "className": "6A",
    "grade": "6",
    "stt": 24,
    "studentCode": "66654506-00-2482",
    "plickersLabel": "6124 - Y Sơ kot Ayŭn (6A)"
  },
  {
    "sbd": "6125",
    "username": "6125",
    "password": "6125",
    "fullName": "Y Sơ Trin Ayŭn",
    "className": "6A",
    "grade": "6",
    "stt": 25,
    "studentCode": "66654506-00-2483",
    "plickersLabel": "6125 - Y Sơ Trin Ayŭn (6A)"
  },
  {
    "sbd": "6126",
    "username": "6126",
    "password": "6126",
    "fullName": "Trần Đức Thịnh",
    "className": "6A",
    "grade": "6",
    "stt": 26,
    "studentCode": "66654506-00-2471",
    "plickersLabel": "6126 - Trần Đức Thịnh (6A)"
  },
  {
    "sbd": "6127",
    "username": "6127",
    "password": "6127",
    "fullName": "Lê Thị Huyễn Trang",
    "className": "6A",
    "grade": "6",
    "stt": 27,
    "studentCode": "66654506-00-2463",
    "plickersLabel": "6127 - Lê Thị Huyễn Trang (6A)"
  },
  {
    "sbd": "6128",
    "username": "6128",
    "password": "6128",
    "fullName": "Y Vita Ayŭn",
    "className": "6A",
    "grade": "6",
    "stt": 28,
    "studentCode": "66654506-00-2484",
    "plickersLabel": "6128 - Y Vita Ayŭn (6A)"
  },
  {
    "sbd": "6129",
    "username": "6129",
    "password": "6129",
    "fullName": "Nông Thị Hà Vy",
    "className": "6A",
    "grade": "6",
    "stt": 29,
    "studentCode": "66654506-00-2464",
    "plickersLabel": "6129 - Nông Thị Hà Vy (6A)"
  },
  {
    "sbd": "6130",
    "username": "6130",
    "password": "6130",
    "fullName": "H Xê Hin Niê",
    "className": "6A",
    "grade": "6",
    "stt": 30,
    "studentCode": "66654506-00-2460",
    "plickersLabel": "6130 - H Xê Hin Niê (6A)"
  },
  {
    "sbd": "6201",
    "username": "6201",
    "password": "6201",
    "fullName": "Y An Bình Niê",
    "className": "6B",
    "grade": "6",
    "stt": 1,
    "studentCode": "66654506-00-2509",
    "plickersLabel": "6201 - Y An Bình Niê (6B)"
  },
  {
    "sbd": "6202",
    "username": "6202",
    "password": "6202",
    "fullName": "Trương Quỳnh Anh",
    "className": "6B",
    "grade": "6",
    "stt": 2,
    "studentCode": "66654506-00-2508",
    "plickersLabel": "6202 - Trương Quỳnh Anh (6B)"
  },
  {
    "sbd": "6203",
    "username": "6203",
    "password": "6203",
    "fullName": "H Bê La Niê",
    "className": "6B",
    "grade": "6",
    "stt": 3,
    "studentCode": "66654506-00-2488",
    "plickersLabel": "6203 - H Bê La Niê (6B)"
  },
  {
    "sbd": "6204",
    "username": "6204",
    "password": "6204",
    "fullName": "K Sơr Bôi",
    "className": "6B",
    "grade": "6",
    "stt": 4,
    "studentCode": "66654506-00-2496",
    "plickersLabel": "6204 - K Sơr Bôi (6B)"
  },
  {
    "sbd": "6205",
    "username": "6205",
    "password": "6205",
    "fullName": "Y Da Phê Niê",
    "className": "6B",
    "grade": "6",
    "stt": 5,
    "studentCode": "66654506-00-2510",
    "plickersLabel": "6205 - Y Da Phê Niê (6B)"
  },
  {
    "sbd": "6206",
    "username": "6206",
    "password": "6206",
    "fullName": "Y Da Phước Niê",
    "className": "6B",
    "grade": "6",
    "stt": 6,
    "studentCode": "66654506-00-2511",
    "plickersLabel": "6206 - Y Da Phước Niê (6B)"
  },
  {
    "sbd": "6207",
    "username": "6207",
    "password": "6207",
    "fullName": "H Diễm Như Ayŭn",
    "className": "6B",
    "grade": "6",
    "stt": 7,
    "studentCode": "66654506-00-2489",
    "plickersLabel": "6207 - H Diễm Như Ayŭn (6B)"
  },
  {
    "sbd": "6208",
    "username": "6208",
    "password": "6208",
    "fullName": "H Du Ri Niê",
    "className": "6B",
    "grade": "6",
    "stt": 8,
    "studentCode": "66654506-00-2490",
    "plickersLabel": "6208 - H Du Ri Niê (6B)"
  },
  {
    "sbd": "6209",
    "username": "6209",
    "password": "6209",
    "fullName": "Nguyễn Hữu Đạt",
    "className": "6B",
    "grade": "6",
    "stt": 9,
    "studentCode": "66654506-00-2500",
    "plickersLabel": "6209 - Nguyễn Hữu Đạt (6B)"
  },
  {
    "sbd": "6210",
    "username": "6210",
    "password": "6210",
    "fullName": "Y Gôl Byă",
    "className": "6B",
    "grade": "6",
    "stt": 10,
    "studentCode": "66654506-00-2512",
    "plickersLabel": "6210 - Y Gôl Byă (6B)"
  },
  {
    "sbd": "6211",
    "username": "6211",
    "password": "6211",
    "fullName": "H Hniêu Niê",
    "className": "6B",
    "grade": "6",
    "stt": 11,
    "studentCode": "66654506-00-2491",
    "plickersLabel": "6211 - H Hniêu Niê (6B)"
  },
  {
    "sbd": "6212",
    "username": "6212",
    "password": "6212",
    "fullName": "Phan Gia Hoàng",
    "className": "6B",
    "grade": "6",
    "stt": 12,
    "studentCode": "66654506-00-2505",
    "plickersLabel": "6212 - Phan Gia Hoàng (6B)"
  },
  {
    "sbd": "6213",
    "username": "6213",
    "password": "6213",
    "fullName": "Hoàng Quốc Huy",
    "className": "6B",
    "grade": "6",
    "stt": 13,
    "studentCode": "66654506-00-2494",
    "plickersLabel": "6213 - Hoàng Quốc Huy (6B)"
  },
  {
    "sbd": "6214",
    "username": "6214",
    "password": "6214",
    "fullName": "Nguyễn Văn Khang",
    "className": "6B",
    "grade": "6",
    "stt": 14,
    "studentCode": "66654506-00-2503",
    "plickersLabel": "6214 - Nguyễn Văn Khang (6B)"
  },
  {
    "sbd": "6215",
    "username": "6215",
    "password": "6215",
    "fullName": "Y Kurin Niê",
    "className": "6B",
    "grade": "6",
    "stt": 15,
    "studentCode": "66654506-00-2513",
    "plickersLabel": "6215 - Y Kurin Niê (6B)"
  },
  {
    "sbd": "6216",
    "username": "6216",
    "password": "6216",
    "fullName": "H Niang Ayŭn",
    "className": "6B",
    "grade": "6",
    "stt": 16,
    "studentCode": "66654506-00-2492",
    "plickersLabel": "6216 - H Niang Ayŭn (6B)"
  },
  {
    "sbd": "6217",
    "username": "6217",
    "password": "6217",
    "fullName": "Nguyễn Đức Niê",
    "className": "6B",
    "grade": "6",
    "stt": 17,
    "studentCode": "66654506-00-2499",
    "plickersLabel": "6217 - Nguyễn Đức Niê (6B)"
  },
  {
    "sbd": "6218",
    "username": "6218",
    "password": "6218",
    "fullName": "Bùi Khắc Phong",
    "className": "6B",
    "grade": "6",
    "stt": 18,
    "studentCode": "66654506-00-2486",
    "plickersLabel": "6218 - Bùi Khắc Phong (6B)"
  },
  {
    "sbd": "6219",
    "username": "6219",
    "password": "6219",
    "fullName": "Y Phung Ayũn",
    "className": "6B",
    "grade": "6",
    "stt": 19,
    "studentCode": "66654506-00-2514",
    "plickersLabel": "6219 - Y Phung Ayũn (6B)"
  },
  {
    "sbd": "6220",
    "username": "6220",
    "password": "6220",
    "fullName": "Lê Quang Sơn",
    "className": "6B",
    "grade": "6",
    "stt": 20,
    "studentCode": "66654506-00-2497",
    "plickersLabel": "6220 - Lê Quang Sơn (6B)"
  },
  {
    "sbd": "6221",
    "username": "6221",
    "password": "6221",
    "fullName": "Lý Trường Thành",
    "className": "6B",
    "grade": "6",
    "stt": 21,
    "studentCode": "66654506-00-2498",
    "plickersLabel": "6221 - Lý Trường Thành (6B)"
  },
  {
    "sbd": "6222",
    "username": "6222",
    "password": "6222",
    "fullName": "Bế Thị Phương Thảo",
    "className": "6B",
    "grade": "6",
    "stt": 22,
    "studentCode": "66654506-00-2485",
    "plickersLabel": "6222 - Bế Thị Phương Thảo (6B)"
  },
  {
    "sbd": "6223",
    "username": "6223",
    "password": "6223",
    "fullName": "Hoàng Thị Thùy Tiên",
    "className": "6B",
    "grade": "6",
    "stt": 23,
    "studentCode": "66654506-00-2495",
    "plickersLabel": "6223 - Hoàng Thị Thùy Tiên (6B)"
  },
  {
    "sbd": "6224",
    "username": "6224",
    "password": "6224",
    "fullName": "H Thảo Trang Niê",
    "className": "6B",
    "grade": "6",
    "stt": 24,
    "studentCode": "66654506-00-2493",
    "plickersLabel": "6224 - H Thảo Trang Niê (6B)"
  },
  {
    "sbd": "6225",
    "username": "6225",
    "password": "6225",
    "fullName": "Nguyễn Thị Ánh Tín",
    "className": "6B",
    "grade": "6",
    "stt": 25,
    "studentCode": "66654506-00-2501",
    "plickersLabel": "6225 - Nguyễn Thị Ánh Tín (6B)"
  },
  {
    "sbd": "6226",
    "username": "6226",
    "password": "6226",
    "fullName": "Đinh Lê Bảo Trọng",
    "className": "6B",
    "grade": "6",
    "stt": 26,
    "studentCode": "66654506-00-2487",
    "plickersLabel": "6226 - Đinh Lê Bảo Trọng (6B)"
  },
  {
    "sbd": "6227",
    "username": "6227",
    "password": "6227",
    "fullName": "Tô Gia Tuệ",
    "className": "6B",
    "grade": "6",
    "stt": 27,
    "studentCode": "66654506-00-2506",
    "plickersLabel": "6227 - Tô Gia Tuệ (6B)"
  },
  {
    "sbd": "6228",
    "username": "6228",
    "password": "6228",
    "fullName": "Nguyễn Võ Ngọc Tường",
    "className": "6B",
    "grade": "6",
    "stt": 28,
    "studentCode": "66654506-00-2504",
    "plickersLabel": "6228 - Nguyễn Võ Ngọc Tường (6B)"
  },
  {
    "sbd": "6229",
    "username": "6229",
    "password": "6229",
    "fullName": "Nguyễn Thị Yến Vy",
    "className": "6B",
    "grade": "6",
    "stt": 29,
    "studentCode": "66654506-00-2502",
    "plickersLabel": "6229 - Nguyễn Thị Yến Vy (6B)"
  },
  {
    "sbd": "6230",
    "username": "6230",
    "password": "6230",
    "fullName": "Trần Thảo Vy",
    "className": "6B",
    "grade": "6",
    "stt": 30,
    "studentCode": "66654506-00-2507",
    "plickersLabel": "6230 - Trần Thảo Vy (6B)"
  },
  {
    "sbd": "6231",
    "username": "6231",
    "password": "6231",
    "fullName": "Y Za Đa Ayun",
    "className": "6B",
    "grade": "6",
    "stt": 31,
    "studentCode": "66654506-00-2516",
    "plickersLabel": "6231 - Y Za Đa Ayun (6B)"
  },
  {
    "sbd": "6232",
    "username": "6232",
    "password": "6232",
    "fullName": "Y Yô Nêm Byã",
    "className": "6B",
    "grade": "6",
    "stt": 32,
    "studentCode": "66654506-00-2515",
    "plickersLabel": "6232 - Y Yô Nêm Byã (6B)"
  },
  {
    "sbd": "6301",
    "username": "6301",
    "password": "6301",
    "fullName": "Nguyễn Như Quỳnh Anh",
    "className": "6C",
    "grade": "6",
    "stt": 1,
    "studentCode": "66654506-00-2535",
    "plickersLabel": "6301 - Nguyễn Như Quỳnh Anh (6C)"
  },
  {
    "sbd": "6302",
    "username": "6302",
    "password": "6302",
    "fullName": "H Âm Byă",
    "className": "6C",
    "grade": "6",
    "stt": 2,
    "studentCode": "66654506-00-2520",
    "plickersLabel": "6302 - H Âm Byă (6C)"
  },
  {
    "sbd": "6303",
    "username": "6303",
    "password": "6303",
    "fullName": "H Bảo An Niê",
    "className": "6C",
    "grade": "6",
    "stt": 3,
    "studentCode": "66654506-00-2521",
    "plickersLabel": "6303 - H Bảo An Niê (6C)"
  },
  {
    "sbd": "6304",
    "username": "6304",
    "password": "6304",
    "fullName": "Bế Ngọc Gia Bảo",
    "className": "6C",
    "grade": "6",
    "stt": 4,
    "studentCode": "66654506-00-2517",
    "plickersLabel": "6304 - Bế Ngọc Gia Bảo (6C)"
  },
  {
    "sbd": "6305",
    "username": "6305",
    "password": "6305",
    "fullName": "Y Bình An Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 5,
    "studentCode": "66654506-00-2539",
    "plickersLabel": "6305 - Y Bình An Ayun (6C)"
  },
  {
    "sbd": "6306",
    "username": "6306",
    "password": "6306",
    "fullName": "Y Ca Rê Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 6,
    "studentCode": "66654506-00-2540",
    "plickersLabel": "6306 - Y Ca Rê Ayun (6C)"
  },
  {
    "sbd": "6307",
    "username": "6307",
    "password": "6307",
    "fullName": "H Doet Niê",
    "className": "6C",
    "grade": "6",
    "stt": 7,
    "studentCode": "66654506-00-2522",
    "plickersLabel": "6307 - H Doet Niê (6C)"
  },
  {
    "sbd": "6308",
    "username": "6308",
    "password": "6308",
    "fullName": "Y Du Sin Niê",
    "className": "6C",
    "grade": "6",
    "stt": 8,
    "studentCode": "66654506-00-2541",
    "plickersLabel": "6308 - Y Du Sin Niê (6C)"
  },
  {
    "sbd": "6309",
    "username": "6309",
    "password": "6309",
    "fullName": "Lưu Tuấn Đạt",
    "className": "6C",
    "grade": "6",
    "stt": 9,
    "studentCode": "66654506-00-2530",
    "plickersLabel": "6309 - Lưu Tuấn Đạt (6C)"
  },
  {
    "sbd": "6310",
    "username": "6310",
    "password": "6310",
    "fullName": "Võ Hải Đăng",
    "className": "6C",
    "grade": "6",
    "stt": 10,
    "studentCode": "66654506-00-2538",
    "plickersLabel": "6310 - Võ Hải Đăng (6C)"
  },
  {
    "sbd": "6311",
    "username": "6311",
    "password": "6311",
    "fullName": "Y Đê Hin Niê",
    "className": "6C",
    "grade": "6",
    "stt": 11,
    "studentCode": "66654506-00-2542",
    "plickersLabel": "6311 - Y Đê Hin Niê (6C)"
  },
  {
    "sbd": "6312",
    "username": "6312",
    "password": "6312",
    "fullName": "Y Gia Hưng Byă",
    "className": "6C",
    "grade": "6",
    "stt": 12,
    "studentCode": "66654506-00-2543",
    "plickersLabel": "6312 - Y Gia Hưng Byă (6C)"
  },
  {
    "sbd": "6313",
    "username": "6313",
    "password": "6313",
    "fullName": "Hồ Hồng Hà",
    "className": "6C",
    "grade": "6",
    "stt": 13,
    "studentCode": "66654506-00-2527",
    "plickersLabel": "6313 - Hồ Hồng Hà (6C)"
  },
  {
    "sbd": "6314",
    "username": "6314",
    "password": "6314",
    "fullName": "Nguyễn Quang Thanh Hưng",
    "className": "6C",
    "grade": "6",
    "stt": 14,
    "studentCode": "66654506-00-2536",
    "plickersLabel": "6314 - Nguyễn Quang Thanh Hưng (6C)"
  },
  {
    "sbd": "6315",
    "username": "6315",
    "password": "6315",
    "fullName": "Y Henry Niê",
    "className": "6C",
    "grade": "6",
    "stt": 15,
    "studentCode": "66654506-00-2544",
    "plickersLabel": "6315 - Y Henry Niê (6C)"
  },
  {
    "sbd": "6316",
    "username": "6316",
    "password": "6316",
    "fullName": "H Hê My Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 16,
    "studentCode": "66654506-00-2523",
    "plickersLabel": "6316 - H Hê My Ayun (6C)"
  },
  {
    "sbd": "6317",
    "username": "6317",
    "password": "6317",
    "fullName": "Nguyễn Viết Huân",
    "className": "6C",
    "grade": "6",
    "stt": 17,
    "studentCode": "66654506-00-2537",
    "plickersLabel": "6317 - Nguyễn Viết Huân (6C)"
  },
  {
    "sbd": "6318",
    "username": "6318",
    "password": "6318",
    "fullName": "Đỗ Duy Khang",
    "className": "6C",
    "grade": "6",
    "stt": 18,
    "studentCode": "66654506-00-2519",
    "plickersLabel": "6318 - Đỗ Duy Khang (6C)"
  },
  {
    "sbd": "6319",
    "username": "6319",
    "password": "6319",
    "fullName": "Nguyễn Bảo Khang",
    "className": "6C",
    "grade": "6",
    "stt": 19,
    "studentCode": "66654506-00-2533",
    "plickersLabel": "6319 - Nguyễn Bảo Khang (6C)"
  },
  {
    "sbd": "6320",
    "username": "6320",
    "password": "6320",
    "fullName": "Lý Anh Khôi",
    "className": "6C",
    "grade": "6",
    "stt": 20,
    "studentCode": "66654506-00-2531",
    "plickersLabel": "6320 - Lý Anh Khôi (6C)"
  },
  {
    "sbd": "6321",
    "username": "6321",
    "password": "6321",
    "fullName": "H Li Bi A Ayŭn",
    "className": "6C",
    "grade": "6",
    "stt": 21,
    "studentCode": "66654506-00-2524",
    "plickersLabel": "6321 - H Li Bi A Ayŭn (6C)"
  },
  {
    "sbd": "6322",
    "username": "6322",
    "password": "6322",
    "fullName": "Lý Trường Luân",
    "className": "6C",
    "grade": "6",
    "stt": 22,
    "studentCode": "66654506-00-2532",
    "plickersLabel": "6322 - Lý Trường Luân (6C)"
  },
  {
    "sbd": "6323",
    "username": "6323",
    "password": "6323",
    "fullName": "Y Nê San Ayũn",
    "className": "6C",
    "grade": "6",
    "stt": 23,
    "studentCode": "66654506-00-2545",
    "plickersLabel": "6323 - Y Nê San Ayũn (6C)"
  },
  {
    "sbd": "6324",
    "username": "6324",
    "password": "6324",
    "fullName": "Đặng Bích Ngọc",
    "className": "6C",
    "grade": "6",
    "stt": 24,
    "studentCode": "66654506-00-2518",
    "plickersLabel": "6324 - Đặng Bích Ngọc (6C)"
  },
  {
    "sbd": "6325",
    "username": "6325",
    "password": "6325",
    "fullName": "Lê Trần Ngọc Nhi",
    "className": "6C",
    "grade": "6",
    "stt": 25,
    "studentCode": "66654506-00-2529",
    "plickersLabel": "6325 - Lê Trần Ngọc Nhi (6C)"
  },
  {
    "sbd": "6326",
    "username": "6326",
    "password": "6326",
    "fullName": "H Nhuyên Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 26,
    "studentCode": "66654506-00-2525",
    "plickersLabel": "6326 - H Nhuyên Ayun (6C)"
  },
  {
    "sbd": "6327",
    "username": "6327",
    "password": "6327",
    "fullName": "Y Quốc Huy Niê",
    "className": "6C",
    "grade": "6",
    "stt": 27,
    "studentCode": "66654506-00-2546",
    "plickersLabel": "6327 - Y Quốc Huy Niê (6C)"
  },
  {
    "sbd": "6328",
    "username": "6328",
    "password": "6328",
    "fullName": "Y Ru Bin Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 28,
    "studentCode": "66654506-00-2547",
    "plickersLabel": "6328 - Y Ru Bin Ayun (6C)"
  },
  {
    "sbd": "6329",
    "username": "6329",
    "password": "6329",
    "fullName": "H Siam Ayun",
    "className": "6C",
    "grade": "6",
    "stt": 29,
    "studentCode": "66654506-00-2526",
    "plickersLabel": "6329 - H Siam Ayun (6C)"
  },
  {
    "sbd": "6330",
    "username": "6330",
    "password": "6330",
    "fullName": "Y Sinh Zin Niê",
    "className": "6C",
    "grade": "6",
    "stt": 30,
    "studentCode": "66654506-00-2548",
    "plickersLabel": "6330 - Y Sinh Zin Niê (6C)"
  },
  {
    "sbd": "6331",
    "username": "6331",
    "password": "6331",
    "fullName": "Lê Quốc Tiến",
    "className": "6C",
    "grade": "6",
    "stt": 31,
    "studentCode": "66654506-00-2528",
    "plickersLabel": "6331 - Lê Quốc Tiến (6C)"
  },
  {
    "sbd": "6332",
    "username": "6332",
    "password": "6332",
    "fullName": "Nguyễn Huy Chí Vĩ",
    "className": "6C",
    "grade": "6",
    "stt": 32,
    "studentCode": "66654506-00-2534",
    "plickersLabel": "6332 - Nguyễn Huy Chí Vĩ (6C)"
  },
  {
    "sbd": "7101",
    "username": "7101",
    "password": "7101",
    "fullName": "Tống Minh Anh",
    "className": "7A",
    "grade": "7",
    "stt": 1,
    "studentCode": "66654506-00-2369",
    "plickersLabel": "7101 - Tống Minh Anh (7A)"
  },
  {
    "sbd": "7102",
    "username": "7102",
    "password": "7102",
    "fullName": "Nguyễn Hứa Quỳnh Anh",
    "className": "7A",
    "grade": "7",
    "stt": 2,
    "studentCode": "66654506-00-2370",
    "plickersLabel": "7102 - Nguyễn Hứa Quỳnh Anh (7A)"
  },
  {
    "sbd": "7103",
    "username": "7103",
    "password": "7103",
    "fullName": "H Bi La Niê",
    "className": "7A",
    "grade": "7",
    "stt": 3,
    "studentCode": "66654506-00-2371",
    "plickersLabel": "7103 - H Bi La Niê (7A)"
  },
  {
    "sbd": "7104",
    "username": "7104",
    "password": "7104",
    "fullName": "H BiSuRi Ayŭn",
    "className": "7A",
    "grade": "7",
    "stt": 4,
    "studentCode": "66654506-00-2372",
    "plickersLabel": "7104 - H BiSuRi Ayŭn (7A)"
  },
  {
    "sbd": "7105",
    "username": "7105",
    "password": "7105",
    "fullName": "Y Chăng Gun Ayŭn",
    "className": "7A",
    "grade": "7",
    "stt": 5,
    "studentCode": "66654506-00-2373",
    "plickersLabel": "7105 - Y Chăng Gun Ayŭn (7A)"
  },
  {
    "sbd": "7106",
    "username": "7106",
    "password": "7106",
    "fullName": "H Chi ưn Niê",
    "className": "7A",
    "grade": "7",
    "stt": 6,
    "studentCode": "66654506-00-2374",
    "plickersLabel": "7106 - H Chi ưn Niê (7A)"
  },
  {
    "sbd": "7107",
    "username": "7107",
    "password": "7107",
    "fullName": "Y Duy Niê",
    "className": "7A",
    "grade": "7",
    "stt": 7,
    "studentCode": "66654506-00-2375",
    "plickersLabel": "7107 - Y Duy Niê (7A)"
  },
  {
    "sbd": "7108",
    "username": "7108",
    "password": "7108",
    "fullName": "Y Đạt Ayŭn",
    "className": "7A",
    "grade": "7",
    "stt": 8,
    "studentCode": "66654506-00-2376",
    "plickersLabel": "7108 - Y Đạt Ayŭn (7A)"
  },
  {
    "sbd": "7109",
    "username": "7109",
    "password": "7109",
    "fullName": "Y Đê Ka Niê",
    "className": "7A",
    "grade": "7",
    "stt": 9,
    "studentCode": "66654506-00-2377",
    "plickersLabel": "7109 - Y Đê Ka Niê (7A)"
  },
  {
    "sbd": "7110",
    "username": "7110",
    "password": "7110",
    "fullName": "Nguyễn Thị Uyên Giang",
    "className": "7A",
    "grade": "7",
    "stt": 10,
    "studentCode": "66654506-00-2378",
    "plickersLabel": "7110 - Nguyễn Thị Uyên Giang (7A)"
  },
  {
    "sbd": "7111",
    "username": "7111",
    "password": "7111",
    "fullName": "H Hmol Niê",
    "className": "7A",
    "grade": "7",
    "stt": 11,
    "studentCode": "66654506-00-2379",
    "plickersLabel": "7111 - H Hmol Niê (7A)"
  },
  {
    "sbd": "7112",
    "username": "7112",
    "password": "7112",
    "fullName": "Tô Ngọc Hân Hmok",
    "className": "7A",
    "grade": "7",
    "stt": 12,
    "studentCode": "66654506-00-2380",
    "plickersLabel": "7112 - Tô Ngọc Hân Hmok (7A)"
  },
  {
    "sbd": "7113",
    "username": "7113",
    "password": "7113",
    "fullName": "Phan Gia Huy",
    "className": "7A",
    "grade": "7",
    "stt": 13,
    "studentCode": "66654506-00-2381",
    "plickersLabel": "7113 - Phan Gia Huy (7A)"
  },
  {
    "sbd": "7114",
    "username": "7114",
    "password": "7114",
    "fullName": "H Kim San Ayŭn",
    "className": "7A",
    "grade": "7",
    "stt": 14,
    "studentCode": "66654506-00-2382",
    "plickersLabel": "7114 - H Kim San Ayŭn (7A)"
  },
  {
    "sbd": "7115",
    "username": "7115",
    "password": "7115",
    "fullName": "H La Ma Niê",
    "className": "7A",
    "grade": "7",
    "stt": 15,
    "studentCode": "66654506-00-2383",
    "plickersLabel": "7115 - H La Ma Niê (7A)"
  },
  {
    "sbd": "7116",
    "username": "7116",
    "password": "7116",
    "fullName": "Trần Khánh Linh",
    "className": "7A",
    "grade": "7",
    "stt": 16,
    "studentCode": "66654506-00-2384",
    "plickersLabel": "7116 - Trần Khánh Linh (7A)"
  },
  {
    "sbd": "7117",
    "username": "7117",
    "password": "7117",
    "fullName": "Tô Thị Diệu Linh",
    "className": "7A",
    "grade": "7",
    "stt": 17,
    "studentCode": "66654506-00-2385",
    "plickersLabel": "7117 - Tô Thị Diệu Linh (7A)"
  },
  {
    "sbd": "7118",
    "username": "7118",
    "password": "7118",
    "fullName": "H Liyan Niê",
    "className": "7A",
    "grade": "7",
    "stt": 18,
    "studentCode": "66654506-00-2386",
    "plickersLabel": "7118 - H Liyan Niê (7A)"
  },
  {
    "sbd": "7119",
    "username": "7119",
    "password": "7119",
    "fullName": "Y Ly Bân Niê",
    "className": "7A",
    "grade": "7",
    "stt": 19,
    "studentCode": "66654506-00-2387",
    "plickersLabel": "7119 - Y Ly Bân Niê (7A)"
  },
  {
    "sbd": "7120",
    "username": "7120",
    "password": "7120",
    "fullName": "Tô Thị Diệu Ly",
    "className": "7A",
    "grade": "7",
    "stt": 20,
    "studentCode": "66654506-00-2388",
    "plickersLabel": "7120 - Tô Thị Diệu Ly (7A)"
  },
  {
    "sbd": "7121",
    "username": "7121",
    "password": "7121",
    "fullName": "Trần Nguyễn Bảo Ngân",
    "className": "7A",
    "grade": "7",
    "stt": 21,
    "studentCode": "66654506-00-2389",
    "plickersLabel": "7121 - Trần Nguyễn Bảo Ngân (7A)"
  },
  {
    "sbd": "7122",
    "username": "7122",
    "password": "7122",
    "fullName": "Huỳnh Trọng Nghĩa",
    "className": "7A",
    "grade": "7",
    "stt": 22,
    "studentCode": "66654506-00-2390",
    "plickersLabel": "7122 - Huỳnh Trọng Nghĩa (7A)"
  },
  {
    "sbd": "7123",
    "username": "7123",
    "password": "7123",
    "fullName": "Phù Thị Yến Nhi",
    "className": "7A",
    "grade": "7",
    "stt": 23,
    "studentCode": "66654506-00-2391",
    "plickersLabel": "7123 - Phù Thị Yến Nhi (7A)"
  },
  {
    "sbd": "7124",
    "username": "7124",
    "password": "7124",
    "fullName": "H Nuăt Niê",
    "className": "7A",
    "grade": "7",
    "stt": 24,
    "studentCode": "66654506-00-2392",
    "plickersLabel": "7124 - H Nuăt Niê (7A)"
  },
  {
    "sbd": "7125",
    "username": "7125",
    "password": "7125",
    "fullName": "Bùi Anh Quân",
    "className": "7A",
    "grade": "7",
    "stt": 25,
    "studentCode": "66654506-00-2393",
    "plickersLabel": "7125 - Bùi Anh Quân (7A)"
  },
  {
    "sbd": "7126",
    "username": "7126",
    "password": "7126",
    "fullName": "Lê Đình Quốc",
    "className": "7A",
    "grade": "7",
    "stt": 26,
    "studentCode": "66654506-00-2394",
    "plickersLabel": "7126 - Lê Đình Quốc (7A)"
  },
  {
    "sbd": "7127",
    "username": "7127",
    "password": "7127",
    "fullName": "Y Ra Hôp Ayŭn",
    "className": "7A",
    "grade": "7",
    "stt": 27,
    "studentCode": "66654506-00-2395",
    "plickersLabel": "7127 - Y Ra Hôp Ayŭn (7A)"
  },
  {
    "sbd": "7128",
    "username": "7128",
    "password": "7128",
    "fullName": "Nguyễn Hữu Sáng",
    "className": "7A",
    "grade": "7",
    "stt": 28,
    "studentCode": "66654506-00-2396",
    "plickersLabel": "7128 - Nguyễn Hữu Sáng (7A)"
  },
  {
    "sbd": "7129",
    "username": "7129",
    "password": "7129",
    "fullName": "Y Sa Ri Byă",
    "className": "7A",
    "grade": "7",
    "stt": 29,
    "studentCode": "66654506-00-2397",
    "plickersLabel": "7129 - Y Sa Ri Byă (7A)"
  },
  {
    "sbd": "7130",
    "username": "7130",
    "password": "7130",
    "fullName": "H Sấy Niê",
    "className": "7A",
    "grade": "7",
    "stt": 30,
    "studentCode": "66654506-00-2398",
    "plickersLabel": "7130 - H Sấy Niê (7A)"
  },
  {
    "sbd": "7131",
    "username": "7131",
    "password": "7131",
    "fullName": "Y Sim Ri Niê",
    "className": "7A",
    "grade": "7",
    "stt": 31,
    "studentCode": "66654506-00-2399",
    "plickersLabel": "7131 - Y Sim Ri Niê (7A)"
  },
  {
    "sbd": "7132",
    "username": "7132",
    "password": "7132",
    "fullName": "Y Sin Che Triêk",
    "className": "7A",
    "grade": "7",
    "stt": 32,
    "studentCode": "66654506-00-2400",
    "plickersLabel": "7132 - Y Sin Che Triêk (7A)"
  },
  {
    "sbd": "7133",
    "username": "7133",
    "password": "7133",
    "fullName": "H Sura Niê",
    "className": "7A",
    "grade": "7",
    "stt": 33,
    "studentCode": "66654506-00-2401",
    "plickersLabel": "7133 - H Sura Niê (7A)"
  },
  {
    "sbd": "7134",
    "username": "7134",
    "password": "7134",
    "fullName": "Lê Văn Nhật Tiến",
    "className": "7A",
    "grade": "7",
    "stt": 34,
    "studentCode": "66654506-00-2402",
    "plickersLabel": "7134 - Lê Văn Nhật Tiến (7A)"
  },
  {
    "sbd": "7135",
    "username": "7135",
    "password": "7135",
    "fullName": "Nguyễn Phạm Ngọc Tín",
    "className": "7A",
    "grade": "7",
    "stt": 35,
    "studentCode": "66654506-00-2403",
    "plickersLabel": "7135 - Nguyễn Phạm Ngọc Tín (7A)"
  },
  {
    "sbd": "7136",
    "username": "7136",
    "password": "7136",
    "fullName": "Nguyễn Hồ Thiên Thanh",
    "className": "7A",
    "grade": "7",
    "stt": 36,
    "studentCode": "66654506-00-2404",
    "plickersLabel": "7136 - Nguyễn Hồ Thiên Thanh (7A)"
  },
  {
    "sbd": "7137",
    "username": "7137",
    "password": "7137",
    "fullName": "Y Thê Bin Byă",
    "className": "7A",
    "grade": "7",
    "stt": 37,
    "studentCode": "66654506-00-2405",
    "plickersLabel": "7137 - Y Thê Bin Byă (7A)"
  },
  {
    "sbd": "7138",
    "username": "7138",
    "password": "7138",
    "fullName": "Y Thu - Y Niê",
    "className": "7A",
    "grade": "7",
    "stt": 38,
    "studentCode": "66654506-00-2406",
    "plickersLabel": "7138 - Y Thu - Y Niê (7A)"
  },
  {
    "sbd": "7139",
    "username": "7139",
    "password": "7139",
    "fullName": "Nguyễn Quốc Triệu",
    "className": "7A",
    "grade": "7",
    "stt": 39,
    "studentCode": "66654506-00-2407",
    "plickersLabel": "7139 - Nguyễn Quốc Triệu (7A)"
  },
  {
    "sbd": "7140",
    "username": "7140",
    "password": "7140",
    "fullName": "H Zi Na Byă",
    "className": "7A",
    "grade": "7",
    "stt": 40,
    "studentCode": "66654506-00-2408",
    "plickersLabel": "7140 - H Zi Na Byă (7A)"
  },
  {
    "sbd": "7141",
    "username": "7141",
    "password": "7141",
    "fullName": "H Zil Niê",
    "className": "7A",
    "grade": "7",
    "stt": 41,
    "studentCode": "66654506-00-2409",
    "plickersLabel": "7141 - H Zil Niê (7A)"
  },
  {
    "sbd": "7201",
    "username": "7201",
    "password": "7201",
    "fullName": "Tô Gia Bảo",
    "className": "7B",
    "grade": "7",
    "stt": 1,
    "studentCode": "66654506-00-2410",
    "plickersLabel": "7201 - Tô Gia Bảo (7B)"
  },
  {
    "sbd": "7202",
    "username": "7202",
    "password": "7202",
    "fullName": "H Chi la Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 2,
    "studentCode": "66654506-00-2411",
    "plickersLabel": "7202 - H Chi la Ayŭn (7B)"
  },
  {
    "sbd": "7203",
    "username": "7203",
    "password": "7203",
    "fullName": "Y Chôi Niê",
    "className": "7B",
    "grade": "7",
    "stt": 3,
    "studentCode": "66654506-00-2412",
    "plickersLabel": "7203 - Y Chôi Niê (7B)"
  },
  {
    "sbd": "7204",
    "username": "7204",
    "password": "7204",
    "fullName": "Y Da Ngâm Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 4,
    "studentCode": "66654506-00-2414",
    "plickersLabel": "7204 - Y Da Ngâm Ayŭn (7B)"
  },
  {
    "sbd": "7205",
    "username": "7205",
    "password": "7205",
    "fullName": "Y Dôl Byă",
    "className": "7B",
    "grade": "7",
    "stt": 5,
    "studentCode": "66654506-00-2415",
    "plickersLabel": "7205 - Y Dôl Byă (7B)"
  },
  {
    "sbd": "7206",
    "username": "7206",
    "password": "7206",
    "fullName": "Y Du sa Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 6,
    "studentCode": "66654506-00-2416",
    "plickersLabel": "7206 - Y Du sa Ayŭn (7B)"
  },
  {
    "sbd": "7207",
    "username": "7207",
    "password": "7207",
    "fullName": "Y Duy Đan Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 7,
    "studentCode": "66654506-00-2417",
    "plickersLabel": "7207 - Y Duy Đan Ayŭn (7B)"
  },
  {
    "sbd": "7208",
    "username": "7208",
    "password": "7208",
    "fullName": "Đỗ Thái Dũng",
    "className": "7B",
    "grade": "7",
    "stt": 8,
    "studentCode": "66654506-00-2418",
    "plickersLabel": "7208 - Đỗ Thái Dũng (7B)"
  },
  {
    "sbd": "7209",
    "username": "7209",
    "password": "7209",
    "fullName": "Y Đê Sa Niê",
    "className": "7B",
    "grade": "7",
    "stt": 9,
    "studentCode": "66654506-00-2419",
    "plickersLabel": "7209 - Y Đê Sa Niê (7B)"
  },
  {
    "sbd": "7210",
    "username": "7210",
    "password": "7210",
    "fullName": "Y Điam Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 10,
    "studentCode": "66654506-00-2420",
    "plickersLabel": "7210 - Y Điam Ayŭn (7B)"
  },
  {
    "sbd": "7211",
    "username": "7211",
    "password": "7211",
    "fullName": "H Đu Ly Niê",
    "className": "7B",
    "grade": "7",
    "stt": 11,
    "studentCode": "66654506-00-2421",
    "plickersLabel": "7211 - H Đu Ly Niê (7B)"
  },
  {
    "sbd": "7212",
    "username": "7212",
    "password": "7212",
    "fullName": "H Giang Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 12,
    "studentCode": "66654506-00-2422",
    "plickersLabel": "7212 - H Giang Ayŭn (7B)"
  },
  {
    "sbd": "7213",
    "username": "7213",
    "password": "7213",
    "fullName": "Đỗ Thị Ngọc Hân",
    "className": "7B",
    "grade": "7",
    "stt": 13,
    "studentCode": "66654506-00-2423",
    "plickersLabel": "7213 - Đỗ Thị Ngọc Hân (7B)"
  },
  {
    "sbd": "7214",
    "username": "7214",
    "password": "7214",
    "fullName": "Lê Bảo Hân",
    "className": "7B",
    "grade": "7",
    "stt": 14,
    "studentCode": "66654506-00-2424",
    "plickersLabel": "7214 - Lê Bảo Hân (7B)"
  },
  {
    "sbd": "7215",
    "username": "7215",
    "password": "7215",
    "fullName": "Nguyễn Hồng Hiếu",
    "className": "7B",
    "grade": "7",
    "stt": 15,
    "studentCode": "66654506-00-2425",
    "plickersLabel": "7215 - Nguyễn Hồng Hiếu (7B)"
  },
  {
    "sbd": "7216",
    "username": "7216",
    "password": "7216",
    "fullName": "H Hoài Niê",
    "className": "7B",
    "grade": "7",
    "stt": 16,
    "studentCode": "66654506-00-2426",
    "plickersLabel": "7216 - H Hoài Niê (7B)"
  },
  {
    "sbd": "7217",
    "username": "7217",
    "password": "7217",
    "fullName": "Lương Đức Huy",
    "className": "7B",
    "grade": "7",
    "stt": 17,
    "studentCode": "66654506-00-2427",
    "plickersLabel": "7217 - Lương Đức Huy (7B)"
  },
  {
    "sbd": "7218",
    "username": "7218",
    "password": "7218",
    "fullName": "H Hương Giang Niê",
    "className": "7B",
    "grade": "7",
    "stt": 18,
    "studentCode": "66654506-00-2429",
    "plickersLabel": "7218 - H Hương Giang Niê (7B)"
  },
  {
    "sbd": "7219",
    "username": "7219",
    "password": "7219",
    "fullName": "H iêng Hđơk",
    "className": "7B",
    "grade": "7",
    "stt": 19,
    "studentCode": "66654506-00-2430",
    "plickersLabel": "7219 - H iêng Hđơk (7B)"
  },
  {
    "sbd": "7220",
    "username": "7220",
    "password": "7220",
    "fullName": "H Ka May Ayũn",
    "className": "7B",
    "grade": "7",
    "stt": 20,
    "studentCode": "66654506-00-2431",
    "plickersLabel": "7220 - H Ka May Ayũn (7B)"
  },
  {
    "sbd": "7221",
    "username": "7221",
    "password": "7221",
    "fullName": "H’ Ka Thy Niê",
    "className": "7B",
    "grade": "7",
    "stt": 21,
    "studentCode": "66654506-00-2432",
    "plickersLabel": "7221 - H’ Ka Thy Niê (7B)"
  },
  {
    "sbd": "7222",
    "username": "7222",
    "password": "7222",
    "fullName": "H Kaza Ayũn",
    "className": "7B",
    "grade": "7",
    "stt": 22,
    "studentCode": "66654506-00-2433",
    "plickersLabel": "7222 - H Kaza Ayũn (7B)"
  },
  {
    "sbd": "7223",
    "username": "7223",
    "password": "7223",
    "fullName": "Đặng Thị Phương Khuyên",
    "className": "7B",
    "grade": "7",
    "stt": 23,
    "studentCode": "66654506-00-2434",
    "plickersLabel": "7223 - Đặng Thị Phương Khuyên (7B)"
  },
  {
    "sbd": "7224",
    "username": "7224",
    "password": "7224",
    "fullName": "Lê Trần Khởi My",
    "className": "7B",
    "grade": "7",
    "stt": 24,
    "studentCode": "66654506-00-2997",
    "plickersLabel": "7224 - Lê Trần Khởi My (7B)"
  },
  {
    "sbd": "7225",
    "username": "7225",
    "password": "7225",
    "fullName": "H Mi Du Ayũn",
    "className": "7B",
    "grade": "7",
    "stt": 25,
    "studentCode": "66654506-00-2435",
    "plickersLabel": "7225 - H Mi Du Ayũn (7B)"
  },
  {
    "sbd": "7226",
    "username": "7226",
    "password": "7226",
    "fullName": "Y Nĭ Ayŭn",
    "className": "7B",
    "grade": "7",
    "stt": 26,
    "studentCode": "66654506-00-2436",
    "plickersLabel": "7226 - Y Nĭ Ayŭn (7B)"
  },
  {
    "sbd": "7227",
    "username": "7227",
    "password": "7227",
    "fullName": "H Nhật Vy Byă",
    "className": "7B",
    "grade": "7",
    "stt": 27,
    "studentCode": "66654506-00-2437",
    "plickersLabel": "7227 - H Nhật Vy Byă (7B)"
  },
  {
    "sbd": "7228",
    "username": "7228",
    "password": "7228",
    "fullName": "Trần Hồ Khánh Ngọc",
    "className": "7B",
    "grade": "7",
    "stt": 28,
    "studentCode": "66654506-00-2438",
    "plickersLabel": "7228 - Trần Hồ Khánh Ngọc (7B)"
  },
  {
    "sbd": "7229",
    "username": "7229",
    "password": "7229",
    "fullName": "Trần Thị Thảo Nguyên",
    "className": "7B",
    "grade": "7",
    "stt": 29,
    "studentCode": "66654506-00-2439",
    "plickersLabel": "7229 - Trần Thị Thảo Nguyên (7B)"
  },
  {
    "sbd": "7230",
    "username": "7230",
    "password": "7230",
    "fullName": "Nguyễn Thành Tường Nguyên",
    "className": "7B",
    "grade": "7",
    "stt": 30,
    "studentCode": "66654506-00-2440",
    "plickersLabel": "7230 - Nguyễn Thành Tường Nguyên (7B)"
  },
  {
    "sbd": "7231",
    "username": "7231",
    "password": "7231",
    "fullName": "H Oen Ni Ayũn",
    "className": "7B",
    "grade": "7",
    "stt": 31,
    "studentCode": "66654506-00-2441",
    "plickersLabel": "7231 - H Oen Ni Ayũn (7B)"
  },
  {
    "sbd": "7232",
    "username": "7232",
    "password": "7232",
    "fullName": "Nguyễn Thiện Minh Quân",
    "className": "7B",
    "grade": "7",
    "stt": 32,
    "studentCode": "66654506-00-2442",
    "plickersLabel": "7232 - Nguyễn Thiện Minh Quân (7B)"
  },
  {
    "sbd": "7233",
    "username": "7233",
    "password": "7233",
    "fullName": "H Sim Byă",
    "className": "7B",
    "grade": "7",
    "stt": 33,
    "studentCode": "66654506-00-2443",
    "plickersLabel": "7233 - H Sim Byă (7B)"
  },
  {
    "sbd": "7234",
    "username": "7234",
    "password": "7234",
    "fullName": "H Têsa Niê",
    "className": "7B",
    "grade": "7",
    "stt": 34,
    "studentCode": "66654506-00-2444",
    "plickersLabel": "7234 - H Têsa Niê (7B)"
  },
  {
    "sbd": "7235",
    "username": "7235",
    "password": "7235",
    "fullName": "Vũ Thảo",
    "className": "7B",
    "grade": "7",
    "stt": 35,
    "studentCode": "66654506-00-2445",
    "plickersLabel": "7235 - Vũ Thảo (7B)"
  },
  {
    "sbd": "7236",
    "username": "7236",
    "password": "7236",
    "fullName": "Nguyễn Thị Mỹ Trâm",
    "className": "7B",
    "grade": "7",
    "stt": 36,
    "studentCode": "66654506-00-2446",
    "plickersLabel": "7236 - Nguyễn Thị Mỹ Trâm (7B)"
  },
  {
    "sbd": "7237",
    "username": "7237",
    "password": "7237",
    "fullName": "Nguyễn Trần Phương Tâm",
    "className": "7B",
    "grade": "7",
    "stt": 37,
    "studentCode": "66654506-00-2447",
    "plickersLabel": "7237 - Nguyễn Trần Phương Tâm (7B)"
  },
  {
    "sbd": "7238",
    "username": "7238",
    "password": "7238",
    "fullName": "Nguyễn Đình Vỹ",
    "className": "7B",
    "grade": "7",
    "stt": 38,
    "studentCode": "66654506-00-2448",
    "plickersLabel": "7238 - Nguyễn Đình Vỹ (7B)"
  },
  {
    "sbd": "7239",
    "username": "7239",
    "password": "7239",
    "fullName": "Võ Trúc Xinh Niê",
    "className": "7B",
    "grade": "7",
    "stt": 39,
    "studentCode": "66654506-00-2449",
    "plickersLabel": "7239 - Võ Trúc Xinh Niê (7B)"
  },
  {
    "sbd": "7240",
    "username": "7240",
    "password": "7240",
    "fullName": "Lưu Ly Như Ý",
    "className": "7B",
    "grade": "7",
    "stt": 40,
    "studentCode": "66654506-00-2450",
    "plickersLabel": "7240 - Lưu Ly Như Ý (7B)"
  },
  {
    "sbd": "7241",
    "username": "7241",
    "password": "7241",
    "fullName": "Y Xin gơ Byă",
    "className": "7B",
    "grade": "7",
    "stt": 41,
    "studentCode": "66654506-00-2451",
    "plickersLabel": "7241 - Y Xin gơ Byă (7B)"
  },
  {
    "sbd": "8101",
    "username": "8101",
    "password": "8101",
    "fullName": "Đặng Thị Bảo Anh",
    "className": "8A",
    "grade": "8",
    "stt": 1,
    "studentCode": "54732598",
    "plickersLabel": "8101 - Đặng Thị Bảo Anh (8A)"
  },
  {
    "sbd": "8102",
    "username": "8102",
    "password": "8102",
    "fullName": "Lý Đức Anh",
    "className": "8A",
    "grade": "8",
    "stt": 2,
    "studentCode": "54732599",
    "plickersLabel": "8102 - Lý Đức Anh (8A)"
  },
  {
    "sbd": "8103",
    "username": "8103",
    "password": "8103",
    "fullName": "Nguyễn Hoàng Mai Anh",
    "className": "8A",
    "grade": "8",
    "stt": 3,
    "studentCode": "54732600",
    "plickersLabel": "8103 - Nguyễn Hoàng Mai Anh (8A)"
  },
  {
    "sbd": "8104",
    "username": "8104",
    "password": "8104",
    "fullName": "Nguyễn Hoàng Nhật Anh",
    "className": "8A",
    "grade": "8",
    "stt": 4,
    "studentCode": "54732601",
    "plickersLabel": "8104 - Nguyễn Hoàng Nhật Anh (8A)"
  },
  {
    "sbd": "8105",
    "username": "8105",
    "password": "8105",
    "fullName": "H Dă Ayũn",
    "className": "8A",
    "grade": "8",
    "stt": 5,
    "studentCode": "54732602",
    "plickersLabel": "8105 - H Dă Ayũn (8A)"
  },
  {
    "sbd": "8106",
    "username": "8106",
    "password": "8106",
    "fullName": "Y Da Minh Ayŭn",
    "className": "8A",
    "grade": "8",
    "stt": 6,
    "studentCode": "54732603",
    "plickersLabel": "8106 - Y Da Minh Ayŭn (8A)"
  },
  {
    "sbd": "8107",
    "username": "8107",
    "password": "8107",
    "fullName": "Y Du Ming Niê",
    "className": "8A",
    "grade": "8",
    "stt": 7,
    "studentCode": "54732604",
    "plickersLabel": "8107 - Y Du Ming Niê (8A)"
  },
  {
    "sbd": "8108",
    "username": "8108",
    "password": "8108",
    "fullName": "Bế Quang Duy",
    "className": "8A",
    "grade": "8",
    "stt": 8,
    "studentCode": "54732605",
    "plickersLabel": "8108 - Bế Quang Duy (8A)"
  },
  {
    "sbd": "8109",
    "username": "8109",
    "password": "8109",
    "fullName": "Cao Xuân Dương",
    "className": "8A",
    "grade": "8",
    "stt": 9,
    "studentCode": "54732606",
    "plickersLabel": "8109 - Cao Xuân Dương (8A)"
  },
  {
    "sbd": "8110",
    "username": "8110",
    "password": "8110",
    "fullName": "Mai Trần Phúc Đan",
    "className": "8A",
    "grade": "8",
    "stt": 10,
    "studentCode": "66654506-00-2996",
    "plickersLabel": "8110 - Mai Trần Phúc Đan (8A)"
  },
  {
    "sbd": "8111",
    "username": "8111",
    "password": "8111",
    "fullName": "H Jăn Niê",
    "className": "8A",
    "grade": "8",
    "stt": 11,
    "studentCode": "54732607",
    "plickersLabel": "8111 - H Jăn Niê (8A)"
  },
  {
    "sbd": "8112",
    "username": "8112",
    "password": "8112",
    "fullName": "H Thảo Ly Ayũn",
    "className": "8A",
    "grade": "8",
    "stt": 12,
    "studentCode": "54732608",
    "plickersLabel": "8112 - H Thảo Ly Ayũn (8A)"
  },
  {
    "sbd": "8113",
    "username": "8113",
    "password": "8113",
    "fullName": "H Ly Ra Niê",
    "className": "8A",
    "grade": "8",
    "stt": 13,
    "studentCode": "54732609",
    "plickersLabel": "8113 - H Ly Ra Niê (8A)"
  },
  {
    "sbd": "8114",
    "username": "8114",
    "password": "8114",
    "fullName": "H Ly Vier Ayũn",
    "className": "8A",
    "grade": "8",
    "stt": 14,
    "studentCode": "54732610",
    "plickersLabel": "8114 - H Ly Vier Ayũn (8A)"
  },
  {
    "sbd": "8115",
    "username": "8115",
    "password": "8115",
    "fullName": "H RôLan Niê",
    "className": "8A",
    "grade": "8",
    "stt": 15,
    "studentCode": "54732611",
    "plickersLabel": "8115 - H RôLan Niê (8A)"
  },
  {
    "sbd": "8116",
    "username": "8116",
    "password": "8116",
    "fullName": "Nguyễn Bảo Ngọc",
    "className": "8A",
    "grade": "8",
    "stt": 16,
    "studentCode": "54732612",
    "plickersLabel": "8116 - Nguyễn Bảo Ngọc (8A)"
  },
  {
    "sbd": "8117",
    "username": "8117",
    "password": "8117",
    "fullName": "Lê Văn Minh Nhật",
    "className": "8A",
    "grade": "8",
    "stt": 17,
    "studentCode": "54732613",
    "plickersLabel": "8117 - Lê Văn Minh Nhật (8A)"
  },
  {
    "sbd": "8118",
    "username": "8118",
    "password": "8118",
    "fullName": "Trần An Phước",
    "className": "8A",
    "grade": "8",
    "stt": 18,
    "studentCode": "54732614",
    "plickersLabel": "8118 - Trần An Phước (8A)"
  },
  {
    "sbd": "8119",
    "username": "8119",
    "password": "8119",
    "fullName": "Trần Lê Bảo Quyên",
    "className": "8A",
    "grade": "8",
    "stt": 19,
    "studentCode": "54732615",
    "plickersLabel": "8119 - Trần Lê Bảo Quyên (8A)"
  },
  {
    "sbd": "8120",
    "username": "8120",
    "password": "8120",
    "fullName": "H Quỳnh Niê",
    "className": "8A",
    "grade": "8",
    "stt": 20,
    "studentCode": "54732616",
    "plickersLabel": "8120 - H Quỳnh Niê (8A)"
  },
  {
    "sbd": "8121",
    "username": "8121",
    "password": "8121",
    "fullName": "Lê Thanh Phong",
    "className": "8A",
    "grade": "8",
    "stt": 21,
    "studentCode": "54732683",
    "plickersLabel": "8121 - Lê Thanh Phong (8A)"
  },
  {
    "sbd": "8122",
    "username": "8122",
    "password": "8122",
    "fullName": "Y Sa Ki Ayŭn",
    "className": "8A",
    "grade": "8",
    "stt": 22,
    "studentCode": "54732617",
    "plickersLabel": "8122 - Y Sa Ki Ayŭn (8A)"
  },
  {
    "sbd": "8123",
    "username": "8123",
    "password": "8123",
    "fullName": "Y Ti Na Ayũn",
    "className": "8A",
    "grade": "8",
    "stt": 23,
    "studentCode": "54732619",
    "plickersLabel": "8123 - Y Ti Na Ayũn (8A)"
  },
  {
    "sbd": "8124",
    "username": "8124",
    "password": "8124",
    "fullName": "Trần Anh Tú",
    "className": "8A",
    "grade": "8",
    "stt": 24,
    "studentCode": "54732621",
    "plickersLabel": "8124 - Trần Anh Tú (8A)"
  },
  {
    "sbd": "8125",
    "username": "8125",
    "password": "8125",
    "fullName": "H Thu Ra Niê",
    "className": "8A",
    "grade": "8",
    "stt": 25,
    "studentCode": "54732622",
    "plickersLabel": "8125 - H Thu Ra Niê (8A)"
  },
  {
    "sbd": "8126",
    "username": "8126",
    "password": "8126",
    "fullName": "Nguyễn Bảo Thy",
    "className": "8A",
    "grade": "8",
    "stt": 26,
    "studentCode": "54732623",
    "plickersLabel": "8126 - Nguyễn Bảo Thy (8A)"
  },
  {
    "sbd": "8127",
    "username": "8127",
    "password": "8127",
    "fullName": "Nguyễn Khánh Trang",
    "className": "8A",
    "grade": "8",
    "stt": 27,
    "studentCode": "54732624",
    "plickersLabel": "8127 - Nguyễn Khánh Trang (8A)"
  },
  {
    "sbd": "8128",
    "username": "8128",
    "password": "8128",
    "fullName": "Hà Phạm Bảo Trâm",
    "className": "8A",
    "grade": "8",
    "stt": 28,
    "studentCode": "66654506-00-2454",
    "plickersLabel": "8128 - Hà Phạm Bảo Trâm (8A)"
  },
  {
    "sbd": "8129",
    "username": "8129",
    "password": "8129",
    "fullName": "Phạm Ngô Bảo Trâm",
    "className": "8A",
    "grade": "8",
    "stt": 29,
    "studentCode": "54732625",
    "plickersLabel": "8129 - Phạm Ngô Bảo Trâm (8A)"
  },
  {
    "sbd": "8130",
    "username": "8130",
    "password": "8130",
    "fullName": "Lê Quang Minh Trí",
    "className": "8A",
    "grade": "8",
    "stt": 30,
    "studentCode": "54732626",
    "plickersLabel": "8130 - Lê Quang Minh Trí (8A)"
  },
  {
    "sbd": "8131",
    "username": "8131",
    "password": "8131",
    "fullName": "Phạm Ngọc Minh Trí",
    "className": "8A",
    "grade": "8",
    "stt": 31,
    "studentCode": "54732627",
    "plickersLabel": "8131 - Phạm Ngọc Minh Trí (8A)"
  },
  {
    "sbd": "8132",
    "username": "8132",
    "password": "8132",
    "fullName": "Y Vê Ni Ayŭn",
    "className": "8A",
    "grade": "8",
    "stt": 32,
    "studentCode": "54732628",
    "plickersLabel": "8132 - Y Vê Ni Ayŭn (8A)"
  },
  {
    "sbd": "8133",
    "username": "8133",
    "password": "8133",
    "fullName": "Y Wũ Niê",
    "className": "8A",
    "grade": "8",
    "stt": 33,
    "studentCode": "54732629",
    "plickersLabel": "8133 - Y Wũ Niê (8A)"
  },
  {
    "sbd": "8134",
    "username": "8134",
    "password": "8134",
    "fullName": "Nguyễn Thị Như Ý",
    "className": "8A",
    "grade": "8",
    "stt": 34,
    "studentCode": "54732630",
    "plickersLabel": "8134 - Nguyễn Thị Như Ý (8A)"
  },
  {
    "sbd": "8135",
    "username": "8135",
    "password": "8135",
    "fullName": "Y ZaWăn Niê",
    "className": "8A",
    "grade": "8",
    "stt": 35,
    "studentCode": "54732631",
    "plickersLabel": "8135 - Y ZaWăn Niê (8A)"
  },
  {
    "sbd": "8201",
    "username": "8201",
    "password": "8201",
    "fullName": "H Quỳnh Anh Byă",
    "className": "8B",
    "grade": "8",
    "stt": 1,
    "studentCode": "54732632",
    "plickersLabel": "8201 - H Quỳnh Anh Byă (8B)"
  },
  {
    "sbd": "8202",
    "username": "8202",
    "password": "8202",
    "fullName": "Nguyễn Hoàng Thiên Ân",
    "className": "8B",
    "grade": "8",
    "stt": 2,
    "studentCode": "54732633",
    "plickersLabel": "8202 - Nguyễn Hoàng Thiên Ân (8B)"
  },
  {
    "sbd": "8203",
    "username": "8203",
    "password": "8203",
    "fullName": "Y Tri Ân Byă",
    "className": "8B",
    "grade": "8",
    "stt": 3,
    "studentCode": "54732634",
    "plickersLabel": "8203 - Y Tri Ân Byă (8B)"
  },
  {
    "sbd": "8204",
    "username": "8204",
    "password": "8204",
    "fullName": "H Ân Nhi Ayŭn",
    "className": "8B",
    "grade": "8",
    "stt": 4,
    "studentCode": "54732635",
    "plickersLabel": "8204 - H Ân Nhi Ayŭn (8B)"
  },
  {
    "sbd": "8205",
    "username": "8205",
    "password": "8205",
    "fullName": "Y Duy Đạt Niê",
    "className": "8B",
    "grade": "8",
    "stt": 5,
    "studentCode": "54732636",
    "plickersLabel": "8205 - Y Duy Đạt Niê (8B)"
  },
  {
    "sbd": "8206",
    "username": "8206",
    "password": "8206",
    "fullName": "Y Đê Lin Niê",
    "className": "8B",
    "grade": "8",
    "stt": 6,
    "studentCode": "54732637",
    "plickersLabel": "8206 - Y Đê Lin Niê (8B)"
  },
  {
    "sbd": "8207",
    "username": "8207",
    "password": "8207",
    "fullName": "Trần Thị Minh Hà",
    "className": "8B",
    "grade": "8",
    "stt": 7,
    "studentCode": "54732638",
    "plickersLabel": "8207 - Trần Thị Minh Hà (8B)"
  },
  {
    "sbd": "8208",
    "username": "8208",
    "password": "8208",
    "fullName": "Lê Hoàng Hân",
    "className": "8B",
    "grade": "8",
    "stt": 8,
    "studentCode": "54732639",
    "plickersLabel": "8208 - Lê Hoàng Hân (8B)"
  },
  {
    "sbd": "8209",
    "username": "8209",
    "password": "8209",
    "fullName": "Nguyễn Cao Bảo Hân",
    "className": "8B",
    "grade": "8",
    "stt": 9,
    "studentCode": "54732640",
    "plickersLabel": "8209 - Nguyễn Cao Bảo Hân (8B)"
  },
  {
    "sbd": "8210",
    "username": "8210",
    "password": "8210",
    "fullName": "H Hyen Ayũn",
    "className": "8B",
    "grade": "8",
    "stt": 10,
    "studentCode": "54732641",
    "plickersLabel": "8210 - H Hyen Ayũn (8B)"
  },
  {
    "sbd": "8211",
    "username": "8211",
    "password": "8211",
    "fullName": "Y KaThê Bkrông",
    "className": "8B",
    "grade": "8",
    "stt": 11,
    "studentCode": "54732642",
    "plickersLabel": "8211 - Y KaThê Bkrông (8B)"
  },
  {
    "sbd": "8212",
    "username": "8212",
    "password": "8212",
    "fullName": "Lê Thái Tuấn Kiệt",
    "className": "8B",
    "grade": "8",
    "stt": 12,
    "studentCode": "54732643",
    "plickersLabel": "8212 - Lê Thái Tuấn Kiệt (8B)"
  },
  {
    "sbd": "8213",
    "username": "8213",
    "password": "8213",
    "fullName": "Trần Bảo Nguyên Khôi",
    "className": "8B",
    "grade": "8",
    "stt": 13,
    "studentCode": "54732645",
    "plickersLabel": "8213 - Trần Bảo Nguyên Khôi (8B)"
  },
  {
    "sbd": "8214",
    "username": "8214",
    "password": "8214",
    "fullName": "Y Khuyn Niê",
    "className": "8B",
    "grade": "8",
    "stt": 14,
    "studentCode": "54732646",
    "plickersLabel": "8214 - Y Khuyn Niê (8B)"
  },
  {
    "sbd": "8215",
    "username": "8215",
    "password": "8215",
    "fullName": "H Lệ Vy Niê",
    "className": "8B",
    "grade": "8",
    "stt": 15,
    "studentCode": "54732647",
    "plickersLabel": "8215 - H Lệ Vy Niê (8B)"
  },
  {
    "sbd": "8216",
    "username": "8216",
    "password": "8216",
    "fullName": "H Loan Byă",
    "className": "8B",
    "grade": "8",
    "stt": 16,
    "studentCode": "54732648",
    "plickersLabel": "8216 - H Loan Byă (8B)"
  },
  {
    "sbd": "8217",
    "username": "8217",
    "password": "8217",
    "fullName": "H Bel Ly Ayŭn",
    "className": "8B",
    "grade": "8",
    "stt": 17,
    "studentCode": "54732649",
    "plickersLabel": "8217 - H Bel Ly Ayŭn (8B)"
  },
  {
    "sbd": "8218",
    "username": "8218",
    "password": "8218",
    "fullName": "H Mai Ta Niê",
    "className": "8B",
    "grade": "8",
    "stt": 18,
    "studentCode": "54732650",
    "plickersLabel": "8218 - H Mai Ta Niê (8B)"
  },
  {
    "sbd": "8219",
    "username": "8219",
    "password": "8219",
    "fullName": "H Quỳnh Na Ayũn",
    "className": "8B",
    "grade": "8",
    "stt": 19,
    "studentCode": "54740069",
    "plickersLabel": "8219 - H Quỳnh Na Ayũn (8B)"
  },
  {
    "sbd": "8220",
    "username": "8220",
    "password": "8220",
    "fullName": "Võ Thị Bảo Ngọc",
    "className": "8B",
    "grade": "8",
    "stt": 20,
    "studentCode": "54732652",
    "plickersLabel": "8220 - Võ Thị Bảo Ngọc (8B)"
  },
  {
    "sbd": "8221",
    "username": "8221",
    "password": "8221",
    "fullName": "Dương Hoàng Đan Nhi",
    "className": "8B",
    "grade": "8",
    "stt": 21,
    "studentCode": "54732653",
    "plickersLabel": "8221 - Dương Hoàng Đan Nhi (8B)"
  },
  {
    "sbd": "8222",
    "username": "8222",
    "password": "8222",
    "fullName": "Huỳnh Tấn Phong",
    "className": "8B",
    "grade": "8",
    "stt": 22,
    "studentCode": "54732654",
    "plickersLabel": "8222 - Huỳnh Tấn Phong (8B)"
  },
  {
    "sbd": "8223",
    "username": "8223",
    "password": "8223",
    "fullName": "Y Sô Phô Ni Niê",
    "className": "8B",
    "grade": "8",
    "stt": 23,
    "studentCode": "54732655",
    "plickersLabel": "8223 - Y Sô Phô Ni Niê (8B)"
  },
  {
    "sbd": "8224",
    "username": "8224",
    "password": "8224",
    "fullName": "Nguyễn Trương An Phúc",
    "className": "8B",
    "grade": "8",
    "stt": 24,
    "studentCode": "54732656",
    "plickersLabel": "8224 - Nguyễn Trương An Phúc (8B)"
  },
  {
    "sbd": "8225",
    "username": "8225",
    "password": "8225",
    "fullName": "Lê Trương Như Quỳnh",
    "className": "8B",
    "grade": "8",
    "stt": 25,
    "studentCode": "54732657",
    "plickersLabel": "8225 - Lê Trương Như Quỳnh (8B)"
  },
  {
    "sbd": "8226",
    "username": "8226",
    "password": "8226",
    "fullName": "H Ra Ti Ayŭn",
    "className": "8B",
    "grade": "8",
    "stt": 26,
    "studentCode": "54732658",
    "plickersLabel": "8226 - H Ra Ti Ayŭn (8B)"
  },
  {
    "sbd": "8227",
    "username": "8227",
    "password": "8227",
    "fullName": "Y Soi Ayũn",
    "className": "8B",
    "grade": "8",
    "stt": 27,
    "studentCode": "54732659",
    "plickersLabel": "8227 - Y Soi Ayũn (8B)"
  },
  {
    "sbd": "8228",
    "username": "8228",
    "password": "8228",
    "fullName": "Bùi Huy Tú",
    "className": "8B",
    "grade": "8",
    "stt": 28,
    "studentCode": "54732660",
    "plickersLabel": "8228 - Bùi Huy Tú (8B)"
  },
  {
    "sbd": "8229",
    "username": "8229",
    "password": "8229",
    "fullName": "Trần Thị Nhật Vi",
    "className": "8B",
    "grade": "8",
    "stt": 29,
    "studentCode": "54732661",
    "plickersLabel": "8229 - Trần Thị Nhật Vi (8B)"
  },
  {
    "sbd": "8230",
    "username": "8230",
    "password": "8230",
    "fullName": "Nguyễn Thị Bảo Vy",
    "className": "8B",
    "grade": "8",
    "stt": 30,
    "studentCode": "54732662",
    "plickersLabel": "8230 - Nguyễn Thị Bảo Vy (8B)"
  },
  {
    "sbd": "8231",
    "username": "8231",
    "password": "8231",
    "fullName": "Y - Yat Niê",
    "className": "8B",
    "grade": "8",
    "stt": 31,
    "studentCode": "54732663",
    "plickersLabel": "8231 - Y - Yat Niê (8B)"
  },
  {
    "sbd": "8232",
    "username": "8232",
    "password": "8232",
    "fullName": "Y Zơn Niê",
    "className": "8B",
    "grade": "8",
    "stt": 32,
    "studentCode": "54732664",
    "plickersLabel": "8232 - Y Zơn Niê (8B)"
  },
  {
    "sbd": "8301",
    "username": "8301",
    "password": "8301",
    "fullName": "H Ân Niê",
    "className": "8C",
    "grade": "8",
    "stt": 1,
    "studentCode": "54732665",
    "plickersLabel": "8301 - H Ân Niê (8C)"
  },
  {
    "sbd": "8302",
    "username": "8302",
    "password": "8302",
    "fullName": "H Chi Ân Niê",
    "className": "8C",
    "grade": "8",
    "stt": 2,
    "studentCode": "54732666",
    "plickersLabel": "8302 - H Chi Ân Niê (8C)"
  },
  {
    "sbd": "8303",
    "username": "8303",
    "password": "8303",
    "fullName": "Phan Minh Đức",
    "className": "8C",
    "grade": "8",
    "stt": 3,
    "studentCode": "54732667",
    "plickersLabel": "8303 - Phan Minh Đức (8C)"
  },
  {
    "sbd": "8304",
    "username": "8304",
    "password": "8304",
    "fullName": "Y Gia Minh Niê",
    "className": "8C",
    "grade": "8",
    "stt": 4,
    "studentCode": "54732668",
    "plickersLabel": "8304 - Y Gia Minh Niê (8C)"
  },
  {
    "sbd": "8305",
    "username": "8305",
    "password": "8305",
    "fullName": "Y Hay Niê",
    "className": "8C",
    "grade": "8",
    "stt": 5,
    "studentCode": "54732669",
    "plickersLabel": "8305 - Y Hay Niê (8C)"
  },
  {
    "sbd": "8306",
    "username": "8306",
    "password": "8306",
    "fullName": "Y Ju Rin Niê",
    "className": "8C",
    "grade": "8",
    "stt": 6,
    "studentCode": "54732670",
    "plickersLabel": "8306 - Y Ju Rin Niê (8C)"
  },
  {
    "sbd": "8307",
    "username": "8307",
    "password": "8307",
    "fullName": "Y Juin Niê",
    "className": "8C",
    "grade": "8",
    "stt": 7,
    "studentCode": "54732671",
    "plickersLabel": "8307 - Y Juin Niê (8C)"
  },
  {
    "sbd": "8308",
    "username": "8308",
    "password": "8308",
    "fullName": "Đặng Lê Hoàng Kim",
    "className": "8C",
    "grade": "8",
    "stt": 8,
    "studentCode": "54732672",
    "plickersLabel": "8308 - Đặng Lê Hoàng Kim (8C)"
  },
  {
    "sbd": "8309",
    "username": "8309",
    "password": "8309",
    "fullName": "H Li Nơ Byă",
    "className": "8C",
    "grade": "8",
    "stt": 9,
    "studentCode": "54732673",
    "plickersLabel": "8309 - H Li Nơ Byă (8C)"
  },
  {
    "sbd": "8310",
    "username": "8310",
    "password": "8310",
    "fullName": "H Mai Ka Niê",
    "className": "8C",
    "grade": "8",
    "stt": 10,
    "studentCode": "54732674",
    "plickersLabel": "8310 - H Mai Ka Niê (8C)"
  },
  {
    "sbd": "8311",
    "username": "8311",
    "password": "8311",
    "fullName": "Y Mức Triêk",
    "className": "8C",
    "grade": "8",
    "stt": 11,
    "studentCode": "54732677",
    "plickersLabel": "8311 - Y Mức Triêk (8C)"
  },
  {
    "sbd": "8312",
    "username": "8312",
    "password": "8312",
    "fullName": "Lăng Hà Diễm My",
    "className": "8C",
    "grade": "8",
    "stt": 12,
    "studentCode": "54732678",
    "plickersLabel": "8312 - Lăng Hà Diễm My (8C)"
  },
  {
    "sbd": "8313",
    "username": "8313",
    "password": "8313",
    "fullName": "Y Nê Lin Ayũn",
    "className": "8C",
    "grade": "8",
    "stt": 13,
    "studentCode": "54732679",
    "plickersLabel": "8313 - Y Nê Lin Ayũn (8C)"
  },
  {
    "sbd": "8314",
    "username": "8314",
    "password": "8314",
    "fullName": "H Nêč Niê",
    "className": "8C",
    "grade": "8",
    "stt": 14,
    "studentCode": "54732680",
    "plickersLabel": "8314 - H Nêč Niê (8C)"
  },
  {
    "sbd": "8315",
    "username": "8315",
    "password": "8315",
    "fullName": "Nguyễn Thị Quỳnh Như",
    "className": "8C",
    "grade": "8",
    "stt": 15,
    "studentCode": "54732681",
    "plickersLabel": "8315 - Nguyễn Thị Quỳnh Như (8C)"
  },
  {
    "sbd": "8316",
    "username": "8316",
    "password": "8316",
    "fullName": "Y Pháp Ayũn",
    "className": "8C",
    "grade": "8",
    "stt": 16,
    "studentCode": "54732682",
    "plickersLabel": "8316 - Y Pháp Ayũn (8C)"
  },
  {
    "sbd": "8317",
    "username": "8317",
    "password": "8317",
    "fullName": "Nguyễn Ngọc Thảo Quỳnh",
    "className": "8C",
    "grade": "8",
    "stt": 17,
    "studentCode": "54732684",
    "plickersLabel": "8317 - Nguyễn Ngọc Thảo Quỳnh (8C)"
  },
  {
    "sbd": "8318",
    "username": "8318",
    "password": "8318",
    "fullName": "Y Ri Zek Ayŭn",
    "className": "8C",
    "grade": "8",
    "stt": 18,
    "studentCode": "54732685",
    "plickersLabel": "8318 - Y Ri Zek Ayŭn (8C)"
  },
  {
    "sbd": "8319",
    "username": "8319",
    "password": "8319",
    "fullName": "H SôPhia Ayũn",
    "className": "8C",
    "grade": "8",
    "stt": 19,
    "studentCode": "54732686",
    "plickersLabel": "8319 - H SôPhia Ayũn (8C)"
  },
  {
    "sbd": "8320",
    "username": "8320",
    "password": "8320",
    "fullName": "Trần Quyết Tiến",
    "className": "8C",
    "grade": "8",
    "stt": 20,
    "studentCode": "54732687",
    "plickersLabel": "8320 - Trần Quyết Tiến (8C)"
  },
  {
    "sbd": "8321",
    "username": "8321",
    "password": "8321",
    "fullName": "H Tuyết Niê",
    "className": "8C",
    "grade": "8",
    "stt": 21,
    "studentCode": "54732688",
    "plickersLabel": "8321 - H Tuyết Niê (8C)"
  },
  {
    "sbd": "8322",
    "username": "8322",
    "password": "8322",
    "fullName": "Huỳnh Tấn Tường",
    "className": "8C",
    "grade": "8",
    "stt": 22,
    "studentCode": "54732689",
    "plickersLabel": "8322 - Huỳnh Tấn Tường (8C)"
  },
  {
    "sbd": "8323",
    "username": "8323",
    "password": "8323",
    "fullName": "Đặng Anh Thư",
    "className": "8C",
    "grade": "8",
    "stt": 23,
    "studentCode": "54732690",
    "plickersLabel": "8323 - Đặng Anh Thư (8C)"
  },
  {
    "sbd": "8324",
    "username": "8324",
    "password": "8324",
    "fullName": "Hoàng Thùy Linh Trang",
    "className": "8C",
    "grade": "8",
    "stt": 24,
    "studentCode": "54732691",
    "plickersLabel": "8324 - Hoàng Thùy Linh Trang (8C)"
  },
  {
    "sbd": "8325",
    "username": "8325",
    "password": "8325",
    "fullName": "Nguyễn Võ Thùy Trâm",
    "className": "8C",
    "grade": "8",
    "stt": 25,
    "studentCode": "54732692",
    "plickersLabel": "8325 - Nguyễn Võ Thùy Trâm (8C)"
  },
  {
    "sbd": "8326",
    "username": "8326",
    "password": "8326",
    "fullName": "Nguyễn Lê Bảo Trâm",
    "className": "8C",
    "grade": "8",
    "stt": 26,
    "studentCode": "54732693",
    "plickersLabel": "8326 - Nguyễn Lê Bảo Trâm (8C)"
  },
  {
    "sbd": "8327",
    "username": "8327",
    "password": "8327",
    "fullName": "Y Truân Niê",
    "className": "8C",
    "grade": "8",
    "stt": 27,
    "studentCode": "54732694",
    "plickersLabel": "8327 - Y Truân Niê (8C)"
  },
  {
    "sbd": "8328",
    "username": "8328",
    "password": "8328",
    "fullName": "Hứa Văn Trung",
    "className": "8C",
    "grade": "8",
    "stt": 28,
    "studentCode": "54732695",
    "plickersLabel": "8328 - Hứa Văn Trung (8C)"
  },
  {
    "sbd": "8329",
    "username": "8329",
    "password": "8329",
    "fullName": "Hứa Văn Trường",
    "className": "8C",
    "grade": "8",
    "stt": 29,
    "studentCode": "54732696",
    "plickersLabel": "8329 - Hứa Văn Trường (8C)"
  },
  {
    "sbd": "8330",
    "username": "8330",
    "password": "8330",
    "fullName": "Lê Nguyễn Như Ý",
    "className": "8C",
    "grade": "8",
    "stt": 30,
    "studentCode": "54732697",
    "plickersLabel": "8330 - Lê Nguyễn Như Ý (8C)"
  },
  {
    "sbd": "8331",
    "username": "8331",
    "password": "8331",
    "fullName": "H Thu Lê Niê",
    "className": "8C",
    "grade": "8",
    "stt": 31,
    "studentCode": "66654506-00-2452",
    "plickersLabel": "8331 - H Thu Lê Niê (8C)"
  },
  {
    "sbd": "9101",
    "username": "9101",
    "password": "9101",
    "fullName": "Nguyễn Thị Bảo An",
    "className": "9A",
    "grade": "9",
    "stt": 1,
    "studentCode": "51492674",
    "plickersLabel": "9101 - Nguyễn Thị Bảo An (9A)"
  },
  {
    "sbd": "9102",
    "username": "9102",
    "password": "9102",
    "fullName": "Hồ Ngọc Bảo An",
    "className": "9A",
    "grade": "9",
    "stt": 2,
    "studentCode": "51478883",
    "plickersLabel": "9102 - Hồ Ngọc Bảo An (9A)"
  },
  {
    "sbd": "9103",
    "username": "9103",
    "password": "9103",
    "fullName": "Y Châu Anh Niê",
    "className": "9A",
    "grade": "9",
    "stt": 3,
    "studentCode": "51492675",
    "plickersLabel": "9103 - Y Châu Anh Niê (9A)"
  },
  {
    "sbd": "9104",
    "username": "9104",
    "password": "9104",
    "fullName": "Y Thiên Ân Ayun",
    "className": "9A",
    "grade": "9",
    "stt": 4,
    "studentCode": "53128302",
    "plickersLabel": "9104 - Y Thiên Ân Ayun (9A)"
  },
  {
    "sbd": "9105",
    "username": "9105",
    "password": "9105",
    "fullName": "Y Chu Bin Ayun",
    "className": "9A",
    "grade": "9",
    "stt": 5,
    "studentCode": "51492676",
    "plickersLabel": "9105 - Y Chu Bin Ayun (9A)"
  },
  {
    "sbd": "9106",
    "username": "9106",
    "password": "9106",
    "fullName": "Y Duy Bình Byă",
    "className": "9A",
    "grade": "9",
    "stt": 6,
    "studentCode": "51492677",
    "plickersLabel": "9106 - Y Duy Bình Byă (9A)"
  },
  {
    "sbd": "9107",
    "username": "9107",
    "password": "9107",
    "fullName": "Y Ya Cun Êban",
    "className": "9A",
    "grade": "9",
    "stt": 7,
    "studentCode": "51492678",
    "plickersLabel": "9107 - Y Ya Cun Êban (9A)"
  },
  {
    "sbd": "9108",
    "username": "9108",
    "password": "9108",
    "fullName": "Y Ra Dat Ayun",
    "className": "9A",
    "grade": "9",
    "stt": 8,
    "studentCode": "51492679",
    "plickersLabel": "9108 - Y Ra Dat Ayun (9A)"
  },
  {
    "sbd": "9109",
    "username": "9109",
    "password": "9109",
    "fullName": "Trần Ngọc Diễm",
    "className": "9A",
    "grade": "9",
    "stt": 9,
    "studentCode": "51492681",
    "plickersLabel": "9109 - Trần Ngọc Diễm (9A)"
  },
  {
    "sbd": "9110",
    "username": "9110",
    "password": "9110",
    "fullName": "H He Hem Byă",
    "className": "9A",
    "grade": "9",
    "stt": 10,
    "studentCode": "51492683",
    "plickersLabel": "9110 - H He Hem Byă (9A)"
  },
  {
    "sbd": "9111",
    "username": "9111",
    "password": "9111",
    "fullName": "Nguyễn Đặng Gia Hân",
    "className": "9A",
    "grade": "9",
    "stt": 11,
    "studentCode": "66654506-00-2453",
    "plickersLabel": "9111 - Nguyễn Đặng Gia Hân (9A)"
  },
  {
    "sbd": "9112",
    "username": "9112",
    "password": "9112",
    "fullName": "H Kân Niê",
    "className": "9A",
    "grade": "9",
    "stt": 12,
    "studentCode": "51492686",
    "plickersLabel": "9112 - H Kân Niê (9A)"
  },
  {
    "sbd": "9113",
    "username": "9113",
    "password": "9113",
    "fullName": "Nguyễn Lê Hoàng",
    "className": "9A",
    "grade": "9",
    "stt": 13,
    "studentCode": "51492684",
    "plickersLabel": "9113 - Nguyễn Lê Hoàng (9A)"
  },
  {
    "sbd": "9114",
    "username": "9114",
    "password": "9114",
    "fullName": "Y JÔN KNUL",
    "className": "9A",
    "grade": "9",
    "stt": 14,
    "studentCode": "51892618",
    "plickersLabel": "9114 - Y JÔN KNUL (9A)"
  },
  {
    "sbd": "9115",
    "username": "9115",
    "password": "9115",
    "fullName": "Hồ Nguyên Khang",
    "className": "9A",
    "grade": "9",
    "stt": 15,
    "studentCode": "51492687",
    "plickersLabel": "9115 - Hồ Nguyên Khang (9A)"
  },
  {
    "sbd": "9116",
    "username": "9116",
    "password": "9116",
    "fullName": "Lê Hà Duy Khôi",
    "className": "9A",
    "grade": "9",
    "stt": 16,
    "studentCode": "51492688",
    "plickersLabel": "9116 - Lê Hà Duy Khôi (9A)"
  },
  {
    "sbd": "9117",
    "username": "9117",
    "password": "9117",
    "fullName": "H Gia Linh Ayũn",
    "className": "9A",
    "grade": "9",
    "stt": 17,
    "studentCode": "51492689",
    "plickersLabel": "9117 - H Gia Linh Ayũn (9A)"
  },
  {
    "sbd": "9118",
    "username": "9118",
    "password": "9118",
    "fullName": "Nguyễn Bảo Ngọc",
    "className": "9A",
    "grade": "9",
    "stt": 18,
    "studentCode": "52688961",
    "plickersLabel": "9118 - Nguyễn Bảo Ngọc (9A)"
  },
  {
    "sbd": "9119",
    "username": "9119",
    "password": "9119",
    "fullName": "Phạm Thảo Ngọc",
    "className": "9A",
    "grade": "9",
    "stt": 19,
    "studentCode": "51492691",
    "plickersLabel": "9119 - Phạm Thảo Ngọc (9A)"
  },
  {
    "sbd": "9120",
    "username": "9120",
    "password": "9120",
    "fullName": "Nguyễn Thị Yến Nhi",
    "className": "9A",
    "grade": "9",
    "stt": 20,
    "studentCode": "51492692",
    "plickersLabel": "9120 - Nguyễn Thị Yến Nhi (9A)"
  },
  {
    "sbd": "9121",
    "username": "9121",
    "password": "9121",
    "fullName": "H Yến Nhi Byă",
    "className": "9A",
    "grade": "9",
    "stt": 21,
    "studentCode": "51492693",
    "plickersLabel": "9121 - H Yến Nhi Byă (9A)"
  },
  {
    "sbd": "9122",
    "username": "9122",
    "password": "9122",
    "fullName": "Y Chu Ni Ayun",
    "className": "9A",
    "grade": "9",
    "stt": 22,
    "studentCode": "51492694",
    "plickersLabel": "9122 - Y Chu Ni Ayun (9A)"
  },
  {
    "sbd": "9123",
    "username": "9123",
    "password": "9123",
    "fullName": "Y Ka Nim Ayun",
    "className": "9A",
    "grade": "9",
    "stt": 23,
    "studentCode": "51492695",
    "plickersLabel": "9123 - Y Ka Nim Ayun (9A)"
  },
  {
    "sbd": "9124",
    "username": "9124",
    "password": "9124",
    "fullName": "Trần Lê Phú",
    "className": "9A",
    "grade": "9",
    "stt": 24,
    "studentCode": "51492696",
    "plickersLabel": "9124 - Trần Lê Phú (9A)"
  },
  {
    "sbd": "9125",
    "username": "9125",
    "password": "9125",
    "fullName": "Nguyễn Thanh Thảo",
    "className": "9A",
    "grade": "9",
    "stt": 25,
    "studentCode": "51492697",
    "plickersLabel": "9125 - Nguyễn Thanh Thảo (9A)"
  },
  {
    "sbd": "9126",
    "username": "9126",
    "password": "9126",
    "fullName": "Y Da Wăk Ayũn",
    "className": "9A",
    "grade": "9",
    "stt": 26,
    "studentCode": "51492699",
    "plickersLabel": "9126 - Y Da Wăk Ayũn (9A)"
  },
  {
    "sbd": "9127",
    "username": "9127",
    "password": "9127",
    "fullName": "H Hân Zi Niê",
    "className": "9A",
    "grade": "9",
    "stt": 27,
    "studentCode": "51492700",
    "plickersLabel": "9127 - H Hân Zi Niê (9A)"
  },
  {
    "sbd": "9128",
    "username": "9128",
    "password": "9128",
    "fullName": "Trần Phương Duyên",
    "className": "9A",
    "grade": "9",
    "stt": 28,
    "studentCode": "54507228",
    "plickersLabel": "9128 - Trần Phương Duyên (9A)"
  },
  {
    "sbd": "9129",
    "username": "9129",
    "password": "9129",
    "fullName": "Đặng Phương Linh",
    "className": "9A",
    "grade": "9",
    "stt": 29,
    "studentCode": "51492368",
    "plickersLabel": "9129 - Đặng Phương Linh (9A)"
  },
  {
    "sbd": "9201",
    "username": "9201",
    "password": "9201",
    "fullName": "Y Anh Niê",
    "className": "9B",
    "grade": "9",
    "stt": 1,
    "studentCode": "51492355",
    "plickersLabel": "9201 - Y Anh Niê (9B)"
  },
  {
    "sbd": "9202",
    "username": "9202",
    "password": "9202",
    "fullName": "Đoàn Thị Mai Anh",
    "className": "9B",
    "grade": "9",
    "stt": 2,
    "studentCode": "51492356",
    "plickersLabel": "9202 - Đoàn Thị Mai Anh (9B)"
  },
  {
    "sbd": "9203",
    "username": "9203",
    "password": "9203",
    "fullName": "Lê Nguyễn Quỳnh Anh",
    "className": "9B",
    "grade": "9",
    "stt": 3,
    "studentCode": "51492357",
    "plickersLabel": "9203 - Lê Nguyễn Quỳnh Anh (9B)"
  },
  {
    "sbd": "9204",
    "username": "9204",
    "password": "9204",
    "fullName": "H Trâm Anh Niê",
    "className": "9B",
    "grade": "9",
    "stt": 4,
    "studentCode": "51492358",
    "plickersLabel": "9204 - H Trâm Anh Niê (9B)"
  },
  {
    "sbd": "9205",
    "username": "9205",
    "password": "9205",
    "fullName": "Y Côn Niê",
    "className": "9B",
    "grade": "9",
    "stt": 5,
    "studentCode": "51492359",
    "plickersLabel": "9205 - Y Côn Niê (9B)"
  },
  {
    "sbd": "9206",
    "username": "9206",
    "password": "9206",
    "fullName": "Nguyễn Hữu Dương",
    "className": "9B",
    "grade": "9",
    "stt": 6,
    "studentCode": "51492360",
    "plickersLabel": "9206 - Nguyễn Hữu Dương (9B)"
  },
  {
    "sbd": "9207",
    "username": "9207",
    "password": "9207",
    "fullName": "H Nghi Đình Niê",
    "className": "9B",
    "grade": "9",
    "stt": 7,
    "studentCode": "51492361",
    "plickersLabel": "9207 - H Nghi Đình Niê (9B)"
  },
  {
    "sbd": "9208",
    "username": "9208",
    "password": "9208",
    "fullName": "H Giang Niê",
    "className": "9B",
    "grade": "9",
    "stt": 8,
    "studentCode": "51492362",
    "plickersLabel": "9208 - H Giang Niê (9B)"
  },
  {
    "sbd": "9209",
    "username": "9209",
    "password": "9209",
    "fullName": "Đoàn Trúc Hà",
    "className": "9B",
    "grade": "9",
    "stt": 9,
    "studentCode": "51492363",
    "plickersLabel": "9209 - Đoàn Trúc Hà (9B)"
  },
  {
    "sbd": "9210",
    "username": "9210",
    "password": "9210",
    "fullName": "Bùi Đức Anh Hoàng",
    "className": "9B",
    "grade": "9",
    "stt": 10,
    "studentCode": "51492364",
    "plickersLabel": "9210 - Bùi Đức Anh Hoàng (9B)"
  },
  {
    "sbd": "9211",
    "username": "9211",
    "password": "9211",
    "fullName": "Nguyễn Ngọc Hồng",
    "className": "9B",
    "grade": "9",
    "stt": 11,
    "studentCode": "51492365",
    "plickersLabel": "9211 - Nguyễn Ngọc Hồng (9B)"
  },
  {
    "sbd": "9212",
    "username": "9212",
    "password": "9212",
    "fullName": "Hoàng Kim Mạnh Linh",
    "className": "9B",
    "grade": "9",
    "stt": 12,
    "studentCode": "51492367",
    "plickersLabel": "9212 - Hoàng Kim Mạnh Linh (9B)"
  },
  {
    "sbd": "9213",
    "username": "9213",
    "password": "9213",
    "fullName": "Chung Thị Trà Linh",
    "className": "9B",
    "grade": "9",
    "stt": 13,
    "studentCode": "51492369",
    "plickersLabel": "9213 - Chung Thị Trà Linh (9B)"
  },
  {
    "sbd": "9214",
    "username": "9214",
    "password": "9214",
    "fullName": "H Hương Ly Niê",
    "className": "9B",
    "grade": "9",
    "stt": 14,
    "studentCode": "51492370",
    "plickersLabel": "9214 - H Hương Ly Niê (9B)"
  },
  {
    "sbd": "9215",
    "username": "9215",
    "password": "9215",
    "fullName": "H Hà My Niê",
    "className": "9B",
    "grade": "9",
    "stt": 15,
    "studentCode": "51492371",
    "plickersLabel": "9215 - H Hà My Niê (9B)"
  },
  {
    "sbd": "9216",
    "username": "9216",
    "password": "9216",
    "fullName": "LÊ PHẠM HẢI NAM",
    "className": "9B",
    "grade": "9",
    "stt": 16,
    "studentCode": "52619376",
    "plickersLabel": "9216 - LÊ PHẠM HẢI NAM (9B)"
  },
  {
    "sbd": "9217",
    "username": "9217",
    "password": "9217",
    "fullName": "Lê Thị Kiều Oanh",
    "className": "9B",
    "grade": "9",
    "stt": 17,
    "studentCode": "51492372",
    "plickersLabel": "9217 - Lê Thị Kiều Oanh (9B)"
  },
  {
    "sbd": "9218",
    "username": "9218",
    "password": "9218",
    "fullName": "Trần Đình Tấn Phát",
    "className": "9B",
    "grade": "9",
    "stt": 18,
    "studentCode": "51492373",
    "plickersLabel": "9218 - Trần Đình Tấn Phát (9B)"
  },
  {
    "sbd": "9219",
    "username": "9219",
    "password": "9219",
    "fullName": "H Phương Niê",
    "className": "9B",
    "grade": "9",
    "stt": 19,
    "studentCode": "51492374",
    "plickersLabel": "9219 - H Phương Niê (9B)"
  },
  {
    "sbd": "9220",
    "username": "9220",
    "password": "9220",
    "fullName": "Phạm Bá Phước",
    "className": "9B",
    "grade": "9",
    "stt": 20,
    "studentCode": "51492375",
    "plickersLabel": "9220 - Phạm Bá Phước (9B)"
  },
  {
    "sbd": "9221",
    "username": "9221",
    "password": "9221",
    "fullName": "H Sa Phiê Niê",
    "className": "9B",
    "grade": "9",
    "stt": 21,
    "studentCode": "51492376",
    "plickersLabel": "9221 - H Sa Phiê Niê (9B)"
  },
  {
    "sbd": "9222",
    "username": "9222",
    "password": "9222",
    "fullName": "H Ha Ra Niê",
    "className": "9B",
    "grade": "9",
    "stt": 22,
    "studentCode": "51492377",
    "plickersLabel": "9222 - H Ha Ra Niê (9B)"
  },
  {
    "sbd": "9223",
    "username": "9223",
    "password": "9223",
    "fullName": "Trần Lê Bảo Thi",
    "className": "9B",
    "grade": "9",
    "stt": 23,
    "studentCode": "51492378",
    "plickersLabel": "9223 - Trần Lê Bảo Thi (9B)"
  },
  {
    "sbd": "9224",
    "username": "9224",
    "password": "9224",
    "fullName": "H Tường Vy Niê",
    "className": "9B",
    "grade": "9",
    "stt": 24,
    "studentCode": "51492379",
    "plickersLabel": "9224 - H Tường Vy Niê (9B)"
  },
  {
    "sbd": "9225",
    "username": "9225",
    "password": "9225",
    "fullName": "Y Ly Wan Niê",
    "className": "9B",
    "grade": "9",
    "stt": 25,
    "studentCode": "51492380",
    "plickersLabel": "9225 - Y Ly Wan Niê (9B)"
  },
  {
    "sbd": "9226",
    "username": "9226",
    "password": "9226",
    "fullName": "H Ri Wan Niê",
    "className": "9B",
    "grade": "9",
    "stt": 26,
    "studentCode": "51492381",
    "plickersLabel": "9226 - H Ri Wan Niê (9B)"
  },
  {
    "sbd": "9227",
    "username": "9227",
    "password": "9227",
    "fullName": "H Rô Wit Niê",
    "className": "9B",
    "grade": "9",
    "stt": 27,
    "studentCode": "51492382",
    "plickersLabel": "9227 - H Rô Wit Niê (9B)"
  },
  {
    "sbd": "9228",
    "username": "9228",
    "password": "9228",
    "fullName": "Lê Như Ý",
    "className": "9B",
    "grade": "9",
    "stt": 28,
    "studentCode": "51492383",
    "plickersLabel": "9228 - Lê Như Ý (9B)"
  },
  {
    "sbd": "9301",
    "username": "9301",
    "password": "9301",
    "fullName": "Lê Văn Tuấn Anh",
    "className": "9C",
    "grade": "9",
    "stt": 1,
    "studentCode": "51493475",
    "plickersLabel": "9301 - Lê Văn Tuấn Anh (9C)"
  },
  {
    "sbd": "9302",
    "username": "9302",
    "password": "9302",
    "fullName": "Y Gia Bảo Niê",
    "className": "9C",
    "grade": "9",
    "stt": 2,
    "studentCode": "51493476",
    "plickersLabel": "9302 - Y Gia Bảo Niê (9C)"
  },
  {
    "sbd": "9303",
    "username": "9303",
    "password": "9303",
    "fullName": "H Du Chi Niê",
    "className": "9C",
    "grade": "9",
    "stt": 3,
    "studentCode": "51493477",
    "plickersLabel": "9303 - H Du Chi Niê (9C)"
  },
  {
    "sbd": "9304",
    "username": "9304",
    "password": "9304",
    "fullName": "Ngô Quỳnh Chi",
    "className": "9C",
    "grade": "9",
    "stt": 4,
    "studentCode": "51493479",
    "plickersLabel": "9304 - Ngô Quỳnh Chi (9C)"
  },
  {
    "sbd": "9305",
    "username": "9305",
    "password": "9305",
    "fullName": "Lê Quốc Đạt",
    "className": "9C",
    "grade": "9",
    "stt": 5,
    "studentCode": "51493480",
    "plickersLabel": "9305 - Lê Quốc Đạt (9C)"
  },
  {
    "sbd": "9306",
    "username": "9306",
    "password": "9306",
    "fullName": "Y Goet Niê",
    "className": "9C",
    "grade": "9",
    "stt": 6,
    "studentCode": "51493481",
    "plickersLabel": "9306 - Y Goet Niê (9C)"
  },
  {
    "sbd": "9307",
    "username": "9307",
    "password": "9307",
    "fullName": "Đỗ Khánh Huy",
    "className": "9C",
    "grade": "9",
    "stt": 7,
    "studentCode": "51493482",
    "plickersLabel": "9307 - Đỗ Khánh Huy (9C)"
  },
  {
    "sbd": "9308",
    "username": "9308",
    "password": "9308",
    "fullName": "Hoàng Quốc Hiệp",
    "className": "9C",
    "grade": "9",
    "stt": 8,
    "studentCode": "51493483",
    "plickersLabel": "9308 - Hoàng Quốc Hiệp (9C)"
  },
  {
    "sbd": "9309",
    "username": "9309",
    "password": "9309",
    "fullName": "H Thu Huyền Niê",
    "className": "9C",
    "grade": "9",
    "stt": 9,
    "studentCode": "51493484",
    "plickersLabel": "9309 - H Thu Huyền Niê (9C)"
  },
  {
    "sbd": "9310",
    "username": "9310",
    "password": "9310",
    "fullName": "Y Jun Niê",
    "className": "9C",
    "grade": "9",
    "stt": 10,
    "studentCode": "51493485",
    "plickersLabel": "9310 - Y Jun Niê (9C)"
  },
  {
    "sbd": "9311",
    "username": "9311",
    "password": "9311",
    "fullName": "H Ni La Ayun",
    "className": "9C",
    "grade": "9",
    "stt": 11,
    "studentCode": "51493486",
    "plickersLabel": "9311 - H Ni La Ayun (9C)"
  },
  {
    "sbd": "9312",
    "username": "9312",
    "password": "9312",
    "fullName": "Hà Đức Lương",
    "className": "9C",
    "grade": "9",
    "stt": 12,
    "studentCode": "51493487",
    "plickersLabel": "9312 - Hà Đức Lương (9C)"
  },
  {
    "sbd": "9313",
    "username": "9313",
    "password": "9313",
    "fullName": "Y Ta Lê Niê",
    "className": "9C",
    "grade": "9",
    "stt": 13,
    "studentCode": "51493488",
    "plickersLabel": "9313 - Y Ta Lê Niê (9C)"
  },
  {
    "sbd": "9314",
    "username": "9314",
    "password": "9314",
    "fullName": "Y Thiện Nhân Niê",
    "className": "9C",
    "grade": "9",
    "stt": 14,
    "studentCode": "51493489",
    "plickersLabel": "9314 - Y Thiện Nhân Niê (9C)"
  },
  {
    "sbd": "9315",
    "username": "9315",
    "password": "9315",
    "fullName": "DƯƠNG MINH NHẬT",
    "className": "9C",
    "grade": "9",
    "stt": 15,
    "studentCode": "52555584",
    "plickersLabel": "9315 - DƯƠNG MINH NHẬT (9C)"
  },
  {
    "sbd": "9316",
    "username": "9316",
    "password": "9316",
    "fullName": "Đỗ Lê Tâm Như",
    "className": "9C",
    "grade": "9",
    "stt": 16,
    "studentCode": "51493490",
    "plickersLabel": "9316 - Đỗ Lê Tâm Như (9C)"
  },
  {
    "sbd": "9317",
    "username": "9317",
    "password": "9317",
    "fullName": "Phạm Lê Tuyết Nhi",
    "className": "9C",
    "grade": "9",
    "stt": 17,
    "studentCode": "51493491",
    "plickersLabel": "9317 - Phạm Lê Tuyết Nhi (9C)"
  },
  {
    "sbd": "9318",
    "username": "9318",
    "password": "9318",
    "fullName": "Y Thô Ny Niê",
    "className": "9C",
    "grade": "9",
    "stt": 18,
    "studentCode": "51493492",
    "plickersLabel": "9318 - Y Thô Ny Niê (9C)"
  },
  {
    "sbd": "9319",
    "username": "9319",
    "password": "9319",
    "fullName": "Y Phao Niê",
    "className": "9C",
    "grade": "9",
    "stt": 19,
    "studentCode": "51493493",
    "plickersLabel": "9319 - Y Phao Niê (9C)"
  },
  {
    "sbd": "9320",
    "username": "9320",
    "password": "9320",
    "fullName": "Trần Đình Tấn Tài",
    "className": "9C",
    "grade": "9",
    "stt": 20,
    "studentCode": "51493494",
    "plickersLabel": "9320 - Trần Đình Tấn Tài (9C)"
  },
  {
    "sbd": "9321",
    "username": "9321",
    "password": "9321",
    "fullName": "Trần Thị Thanh Thúy",
    "className": "9C",
    "grade": "9",
    "stt": 21,
    "studentCode": "51493496",
    "plickersLabel": "9321 - Trần Thị Thanh Thúy (9C)"
  },
  {
    "sbd": "9322",
    "username": "9322",
    "password": "9322",
    "fullName": "Hoàng Bảo Trân",
    "className": "9C",
    "grade": "9",
    "stt": 22,
    "studentCode": "51493497",
    "plickersLabel": "9322 - Hoàng Bảo Trân (9C)"
  },
  {
    "sbd": "9323",
    "username": "9323",
    "password": "9323",
    "fullName": "H Uri Niê",
    "className": "9C",
    "grade": "9",
    "stt": 23,
    "studentCode": "51493498",
    "plickersLabel": "9323 - H Uri Niê (9C)"
  },
  {
    "sbd": "9324",
    "username": "9324",
    "password": "9324",
    "fullName": "Bế Thị Hà Vy",
    "className": "9C",
    "grade": "9",
    "stt": 24,
    "studentCode": "51493499",
    "plickersLabel": "9324 - Bế Thị Hà Vy (9C)"
  },
  {
    "sbd": "9325",
    "username": "9325",
    "password": "9325",
    "fullName": "Y Ka Wan Ayun",
    "className": "9C",
    "grade": "9",
    "stt": 25,
    "studentCode": "51493500",
    "plickersLabel": "9325 - Y Ka Wan Ayun (9C)"
  },
  {
    "sbd": "9326",
    "username": "9326",
    "password": "9326",
    "fullName": "Y Ba Zan Ayun",
    "className": "9C",
    "grade": "9",
    "stt": 26,
    "studentCode": "51493501",
    "plickersLabel": "9326 - Y Ba Zan Ayun (9C)"
  },
  {
    "sbd": "9327",
    "username": "9327",
    "password": "9327",
    "fullName": "Y Ziam Ayun",
    "className": "9C",
    "grade": "9",
    "stt": 27,
    "studentCode": "51493502",
    "plickersLabel": "9327 - Y Ziam Ayun (9C)"
  }
];

export const STUDENT_BY_SBD: Record<string, RosterStudentRecord> = Object.fromEntries(
  STUDENTS_2026_ROSTER.map((s) => [s.sbd, s])
);

export const STUDENT_BY_CODE: Record<string, RosterStudentRecord> = Object.fromEntries(
  STUDENTS_2026_ROSTER.map((s) => [s.studentCode.toUpperCase(), s])
);

export const STUDENTS_BY_CLASS: Record<string, RosterStudentRecord[]> = (() => {
  const map: Record<string, RosterStudentRecord[]> = {};
  for (const s of STUDENTS_2026_ROSTER) {
    if (!map[s.className]) map[s.className] = [];
    map[s.className].push(s);
  }
  for (const cls of Object.keys(map)) {
    map[cls].sort((a, b) => a.stt - b.stt);
  }
  return map;
})();

/**
 * Chuẩn hóa chuỗi SBD do người dùng nhập hoặc OMR quét (bỏ khoảng trắng, ký tự không phải số).
 */
export function normalizeSbd(raw?: string | null): string {
  if (!raw) return '';
  const digits = String(raw).trim().replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 4) return digits;
  if (digits.length > 4 && digits.startsWith('0')) {
    return digits.replace(/^0+/, '').padStart(4, '0').slice(-4);
  }
  return digits;
}

/**
 * Tra cứu học sinh theo SBD 4 chữ số từ nguồn chuẩn 358 học sinh.
 * Trả về null nếu không có trong danh sách chính thức.
 */
export function findStudentBySbd(rawSbd?: string | null): RosterStudentRecord | null {
  const normalized = normalizeSbd(rawSbd);
  if (!normalized) return null;
  if (STUDENT_BY_SBD[normalized]) return STUDENT_BY_SBD[normalized];
  const rawUpper = String(rawSbd || '').trim().toUpperCase();
  if (STUDENT_BY_CODE[rawUpper]) return STUDENT_BY_CODE[rawUpper];
  return null;
}

/**
 * Kiểm tra xem một SBD 4 chữ số có nằm trong danh sách 358 học sinh chính thức không.
 */
export function isOfficialStudentSbd(rawSbd?: string | null): boolean {
  return findStudentBySbd(rawSbd) !== null;
}

/**
 * Lấy danh sách học sinh của một lớp (sắp xếp theo STT).
 */
export function getOfficialStudentsByClass(className?: string | null): RosterStudentRecord[] {
  if (!className) return [];
  const key = String(className).trim().toUpperCase();
  return STUDENTS_BY_CLASS[key] || [];
}

/**
 * Lấy toàn bộ học sinh của một khối (6, 7, 8, 9).
 */
export function getOfficialStudentsByGrade(grade?: string | null): RosterStudentRecord[] {
  if (!grade) return [];
  const g = String(grade).replace(/\D/g, '');
  return STUDENTS_2026_ROSTER.filter((s) => s.grade === g);
}

/**
 * Sinh ID người dùng cố định cho học sinh từ SBD.
 */
export function getOfficialStudentUserId(sbd: string): string {
  return `stu_${sbd}`;
}

/**
 * Chuyển bản ghi danh sách chuẩn sang UserProfile dùng chung toàn hệ thống EduTest PRO.
 */
export function rosterToUserProfile(s: RosterStudentRecord, now?: string): UserProfile {
  const timestamp = now || new Date().toISOString();
  return {
    id: getOfficialStudentUserId(s.sbd),
    email: `${s.sbd}@edutest.edu.vn`,
    username: s.username,
    password: s.password,
    displayName: s.fullName,
    role: 'student',
    status: 'active',
    sbd: s.sbd,
    grade: s.grade,
    stt: s.stt,
    studentCode: s.studentCode,
    plickersLabel: s.plickersLabel,
    className: s.className,
    classIds: [s.className],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Kiểm chứng tính toàn vẹn của danh sách 358 học sinh.
 */
export function buildRosterVerificationReport(): RosterVerificationReport {
  const seen = new Set<string>();
  const duplicateSbds: string[] = [];
  const classCounts: Record<string, number> = {};

  for (const s of STUDENTS_2026_ROSTER) {
    if (seen.has(s.sbd)) duplicateSbds.push(s.sbd);
    seen.add(s.sbd);
    classCounts[s.className] = (classCounts[s.className] || 0) + 1;
  }

  return {
    version: OFFICIAL_ROSTER_VERSION,
    totalStudents: STUDENTS_2026_ROSTER.length,
    expectedStudents: OFFICIAL_STUDENT_COUNT,
    uniqueSbdCount: seen.size,
    duplicateSbds,
    classCounts,
    isValid:
      STUDENTS_2026_ROSTER.length === 358 &&
      seen.size === 358 &&
      duplicateSbds.length === 0,
  };
}
