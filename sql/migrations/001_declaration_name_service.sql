CREATE TABLE IF NOT EXISTS declaration_name_mapping (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  normalized_name VARCHAR(255) NOT NULL,
  normalized_name_eng VARCHAR(255) NOT NULL,
  raw_name VARCHAR(255) NOT NULL,
  raw_name_eng VARCHAR(255) NOT NULL,
  row_count INT NOT NULL DEFAULT 0,
  existing_declaration_variants TEXT NULL,
  existing_eng_variants TEXT NULL,
  declaration_name VARCHAR(100) NULL,
  customs_declaration_name_eng VARCHAR(100) NULL,
  confidence DECIMAL(4,3) NULL,
  review_required TINYINT(1) NOT NULL DEFAULT 1,
  review_reason VARCHAR(500) NULL,
  status ENUM('PENDING','GENERATING','APPROVED','REVIEW_REQUIRED','REJECTED','FAILED') NOT NULL DEFAULT 'PENDING',
  source VARCHAR(50) NOT NULL DEFAULT 'template',
  prompt_version VARCHAR(50) NULL,
  model_version VARCHAR(100) NULL,
  approved_by VARCHAR(100) NULL,
  approved_at DATETIME NULL,
  rejected_by VARCHAR(100) NULL,
  rejected_at DATETIME NULL,
  reject_reason VARCHAR(500) NULL,
  error_message TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_declaration_name_pair (normalized_name, normalized_name_eng),
  KEY idx_declaration_name_status (status),
  KEY idx_declaration_name_review (review_required, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS declaration_name_generation_job (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  status ENUM('PENDING','RUNNING','COMPLETED','FAILED') NOT NULL DEFAULT 'PENDING',
  input_count INT NOT NULL DEFAULT 0,
  success_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  review_count INT NOT NULL DEFAULT 0,
  error_message TEXT NULL,
  created_by VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS declaration_name_generation_job_item (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  job_id BIGINT NOT NULL,
  mapping_id BIGINT NOT NULL,
  status ENUM('PENDING','SUCCESS','FAILED') NOT NULL DEFAULT 'PENDING',
  error_message TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_job_mapping (job_id, mapping_id),
  KEY idx_job_item_job (job_id),
  CONSTRAINT fk_generation_job_item_job FOREIGN KEY (job_id) REFERENCES declaration_name_generation_job(id),
  CONSTRAINT fk_generation_job_item_mapping FOREIGN KEY (mapping_id) REFERENCES declaration_name_mapping(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS declaration_name_audit_log (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  mapping_id BIGINT NOT NULL,
  action VARCHAR(50) NOT NULL,
  actor VARCHAR(100) NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_mapping (mapping_id),
  CONSTRAINT fk_declaration_name_audit_mapping FOREIGN KEY (mapping_id) REFERENCES declaration_name_mapping(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
