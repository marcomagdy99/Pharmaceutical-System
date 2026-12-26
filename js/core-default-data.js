/**
 * @file core-default-data.js
 * @description DEFAULT_MASTER_DATA seed structure, extracted verbatim from app.js.
 * Loaded before app.js on every page that loads app.js.
 */

const DEFAULT_MASTER_DATA = {
  currentUser: {
    id: "u1790626000010",
    email: "admin@pharmacare.com",
    name: "System Admin",
    nameAr: "System Admin",
    role: "admin",
    employeeCode: "ADM-001",
    photoURL: "",
    lang: "en",
    hireDate: "2021-01-01",
    leaveBalance: {
      annual: 21,
      sick: 7,
      emergency: 6,
      unpaid: 0,
      maternity: 90,
    },
  },
  // Bootstrap Admin account only — all company users load from Firebase / Admin DB
  users: [
      {
          "id": "u1790626000010",
          "name": "System Admin",
          "nameAr": "System Admin",
          "role": "admin",
          "employeeCode": "ADM-001",
          "areaIds": [],
          "area": null,
          "areaId": null,
          "hireDate": "2021-01-01",
          "email": "admin@pharmacare.com",
          "phone": "+20100111222",
          "status": "Active",
          "passwordHash": "9e3fb73091725b6689773b1bda8abe9e3db91c52a8c343fa074aaf8990e44f0f",
          "mustChangePassword": false,
          "code": "ADM-001",
          "leaveBalance": {
              "annual": 21,
              "casual": 6,
              "emergency": 6,
              "sick": 7,
              "unpaid": 0,
              "maternity": 90
          },
          "managerId": null
      }
  ],
  specialties: [
  {
    "id": "spec_im",
    "code": "IM",
    "name": "IM",
    "description": "Internal Medicine",
    "nameAr": "IM",
    "aliases": [
      "INTERNAL MEDICINE",
      "Internal Medicine",
      "باطنة",
      "باطنة عامة"
    ]
  },
  {
    "id": "spec_card",
    "code": "CARD",
    "name": "CARD",
    "description": "Cardiology",
    "nameAr": "CARD",
    "aliases": [
      "CARD",
      "CARDIO",
      "INTERNAL - Card",
      "Cardiology",
      "قلب",
      "أمراض قلب"
    ]
  },
  {
    "id": "spec_diab",
    "code": "DIAB",
    "name": "DIAB",
    "description": "Diabetes & Endocrinology",
    "nameAr": "DIAB",
    "aliases": [
      "Diabt",
      "IM-Diabet",
      "INTERNAL - DIABT",
      "Diabetes",
      "Endocrinology",
      "سكر",
      "غدد صماء"
    ]
  },
  {
    "id": "spec_git",
    "code": "GIT",
    "name": "GIT",
    "description": "Gastroenterology & Hepatology",
    "nameAr": "GIT",
    "aliases": [
      "Git",
      "INTERNAL - GASTRO",
      "Gastroenterology",
      "جهاز هضمي",
      "كبد"
    ]
  },
  {
    "id": "spec_neph",
    "code": "NEPH",
    "name": "NEPH",
    "description": "Nephrology",
    "nameAr": "NEPH",
    "aliases": [
      "NEPH",
      "NEP",
      "Nephro",
      "INTERNAL - NEPH",
      "Nephrology",
      "كلى",
      "أمراض كلى"
    ]
  },
  {
    "id": "spec_chest",
    "code": "CHEST",
    "name": "CHEST",
    "description": "Pulmonology & Chest",
    "nameAr": "CHEST",
    "aliases": [
      "Chest",
      "CHT",
      "Pulmonology",
      "صدر",
      "جهاز تنفسي"
    ]
  },
  {
    "id": "spec_neuro",
    "code": "NEURO",
    "name": "NEURO",
    "description": "Neurology & Stroke",
    "nameAr": "NEURO",
    "aliases": [
      "Neuro",
      "Cns",
      "Stroke",
      "Neurology",
      "مخ وأعصاب"
    ]
  },
  {
    "id": "spec_orth",
    "code": "ORTH",
    "name": "ORTH",
    "description": "Orthopedics",
    "nameAr": "ORTH",
    "aliases": [
      "ORTH",
      "ortho",
      "Orthopedics",
      "عظام",
      "جراحة عظام"
    ]
  },
  {
    "id": "spec_ped",
    "code": "PED",
    "name": "PED",
    "description": "Pediatrics & Neonatology",
    "nameAr": "PED",
    "aliases": [
      "PEDIATRIC",
      "Pediatric",
      "Pediatrics",
      "أطفال",
      "حديثي الولادة"
    ]
  },
  {
    "id": "spec_gyn",
    "code": "GYN",
    "name": "GYN",
    "description": "Obstetrics & Gynecology (IVF)",
    "nameAr": "GYN",
    "aliases": [
      "Gyna",
      "OB/GYN Doctor",
      "IVF",
      "Gynecology",
      "نساء",
      "توليد"
    ]
  },
  {
    "id": "spec_uro",
    "code": "URO",
    "name": "URO",
    "description": "Urology & Andrology",
    "nameAr": "URO",
    "aliases": [
      "UROLOGY",
      "Urology",
      "Andrology",
      "مسالك",
      "ذكورة"
    ]
  },
  {
    "id": "spec_ent",
    "code": "ENT",
    "name": "ENT",
    "description": "Ear, Nose & Throat",
    "nameAr": "ENT",
    "aliases": [
      "ENT",
      "أنف وأذن",
      "أنف وأذن وحنجرة"
    ]
  },
  {
    "id": "spec_ophth",
    "code": "OPHTH",
    "name": "OPHTH",
    "description": "Ophthalmology",
    "nameAr": "OPHTH",
    "aliases": [
      "Opth",
      "OPTHALMOLOGY",
      "Ophthalmology",
      "عيون",
      "رمد"
    ]
  },
  {
    "id": "spec_derma",
    "code": "DERMA",
    "name": "DERMA",
    "description": "Dermatology",
    "nameAr": "DERMA",
    "aliases": [
      "DERMA",
      "Dermatology",
      "جلدية",
      "تناسلية"
    ]
  },
  {
    "id": "spec_rheum",
    "code": "RHEUM",
    "name": "RHEUM",
    "description": "Rheumatology & Immunology",
    "nameAr": "RHEUM",
    "aliases": [
      "Rheum",
      "Rheumatology",
      "روماتيزم",
      "مناعة"
    ]
  },
  {
    "id": "spec_hem",
    "code": "HEM",
    "name": "HEM",
    "description": "Hematology",
    "nameAr": "HEM",
    "aliases": [
      "Heamtology",
      "HEAMATOLOGY",
      "Hematology",
      "أمراض دم"
    ]
  },
  {
    "id": "spec_onc",
    "code": "ONC",
    "name": "ONC",
    "description": "Oncology",
    "nameAr": "ONC",
    "aliases": [
      "Oncology",
      "ONCOLOGY",
      "أورام"
    ]
  },
  {
    "id": "spec_surg",
    "code": "SURG",
    "name": "SURG",
    "description": "General Surgery",
    "nameAr": "SURG",
    "aliases": [
      "Surgeon",
      "Surgery",
      "General Surgery",
      "جراحة",
      "جراحة عامة"
    ]
  },
  {
    "id": "spec_vas",
    "code": "VAS",
    "name": "VAS",
    "description": "Vascular Surgery",
    "nameAr": "VAS",
    "aliases": [
      "Vascular",
      "Vascular Surgery",
      "أوعية دموية"
    ]
  },
  {
    "id": "spec_pls",
    "code": "PLS",
    "name": "PLS",
    "description": "Plastic Surgery & Burns",
    "nameAr": "PLS",
    "aliases": [
      "Plastic Surgery",
      "Burn unit",
      "تجميل",
      "حروق"
    ]
  },
  {
    "id": "spec_psych",
    "code": "PSYCH",
    "name": "PSYCH",
    "description": "Psychiatry & Mental Health",
    "nameAr": "PSYCH",
    "aliases": [
      "Psych",
      "Psychiatry",
      "نفسية",
      "عصبية"
    ]
  },
  {
    "id": "spec_dent",
    "code": "DENT",
    "name": "DENT",
    "description": "Dentistry",
    "nameAr": "DENT",
    "aliases": [
      "Dent",
      "DENT",
      "Dentistry",
      "أسنان"
    ]
  },
  {
    "id": "spec_gp",
    "code": "GP",
    "name": "GP",
    "description": "General Practice / Family Medicine",
    "nameAr": "GP",
    "aliases": [
      "GPS",
      "Family Physician",
      "GP",
      "ممارس عام",
      "طب أسرة"
    ]
  },
  {
    "id": "spec_icu",
    "code": "ICU",
    "name": "ICU",
    "description": "Critical Care & ICU",
    "nameAr": "ICU",
    "aliases": [
      "ICU",
      "Emergency",
      "طوارئ",
      "عناية مركزة"
    ]
  },
  {
    "id": "spec_nut",
    "code": "NUT",
    "name": "NUT",
    "description": "Clinical Nutrition",
    "nameAr": "NUT",
    "aliases": [
      "NUTRITION",
      "Nutrition",
      "تغذية علاجية"
    ]
  },
  {
    "id": "spec_pt",
    "code": "PT",
    "name": "PT",
    "description": "Physiotherapy & Rehabilitation",
    "nameAr": "PT",
    "aliases": [
      "PHSOTHRAPY",
      "Physiotherapy",
      "علاج طبيعي"
    ]
  },
  {
    "id": "spec_other",
    "code": "OTHER",
    "name": "OTHER",
    "description": "Other Specialty",
    "nameAr": "OTHER",
    "aliases": [
      "Other",
      "أخرى"
    ]
  }
],
  areas: [],
  productLines: [],
  doctors: [],
  hospitals: [],
  pharmacies: [],
  visits: [],
  leaves: [],
  expenses: [],
  services: [],
  sales: [],
  announcements: [],
  notifications: [],
  distributors: [
    { id: "dist_1790626000001", name: "Ibn Sina Pharma", type: "commercial", columnMap: null },
    { id: "dist_1790626000002", name: "United Company of Pharmacists (UCP)", type: "commercial", columnMap: null },
    { id: "dist_1790626000003", name: "Overseas", type: "commercial", columnMap: null },
  ],
  pharmacyOverrides: [],
  publicHolidays: [{ date: "2026-10-06", title: "Armed Forces Day", titleAr: "Armed Forces Day" }],
};


if (typeof window !== "undefined") window.DEFAULT_MASTER_DATA = DEFAULT_MASTER_DATA;
if (typeof globalThis !== "undefined") globalThis.DEFAULT_MASTER_DATA = DEFAULT_MASTER_DATA;
