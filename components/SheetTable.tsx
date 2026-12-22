generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id           Int      @id @default(autoincrement())
  username     String   @unique
  passwordHash String
  role         String   @default("user")
  active       Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}

model AppSetting {
  key   String @id
  value String
}

model ExcelFile {
  id        Int      @id @default(autoincrement())
  ownerId   Int
  fileName  String
  fileType  String   @default("xlsx")
  size      Int      @default(0)
  data      Bytes?
  parsed    Boolean  @default(false)
  parseStatus String @default("pending") // pending | parsing | done | error
  parseError String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  deletedAt DateTime?
  sheets    ExcelSheet[]
  @@index([ownerId])
}

model ExcelSheet {
  id          Int      @id @default(autoincrement())
  fileId      Int
  name        String
  columns     Json
  merges      Json?
  colWidths   Json?
  conditions  Json?
  autoFilter  Json?
  sortOrder   Int      @default(0)
  file        ExcelFile @relation(fields: [fileId], references: [id], onDelete: Cascade)
  rows        ExcelRow[]
  @@index([fileId])
}

model ExcelRow {
  id        Int      @id @default(autoincrement())
  sheetId   Int
  rowIndex  Int      @default(0)
  data      Json
  version   Int      @default(1)
  updatedAt DateTime @updatedAt
  sheet     ExcelSheet @relation(fields: [sheetId], references: [id], onDelete: Cascade)
  @@index([sheetId, rowIndex])
}

model ShareItem {
  id        Int      @id @default(autoincrement())
  title     String
  type      String
  url       String?
  fileId    Int?
  note      String?
  visible   Boolean  @default(true)
  createdBy Int
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model SheetPage {
  id        Int      @id @default(autoincrement())
  ownerId   Int?
  name      String
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model RecordHistory {
  id        Int      @id @default(autoincrement())
  tableName String
  recordId  Int
  snapshot  Json
  changedBy Int?
  changedAt DateTime @default(now())
  reason    String?
}
