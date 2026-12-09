CREATE TABLE IF NOT EXISTS projects (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    organization VARCHAR(200),
    description TEXT NOT NULL,
    image_url TEXT,
    tech_stack JSON NOT NULL,
    features JSON NOT NULL,
    live_url TEXT,
    github_url TEXT,
    display_order INT NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY projects_public_order_idx (is_published, display_order, id)
);

CREATE TABLE IF NOT EXISTS contacts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(200) NOT NULL,
    phone VARCHAR(50),
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY contacts_created_at_idx (created_at),
    KEY contacts_unread_idx (is_read, created_at)
);

CREATE TABLE IF NOT EXISTS site_settings (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    title VARCHAR(200) NOT NULL,
    phone VARCHAR(50) NOT NULL,
    email VARCHAR(200) NOT NULL,
    location VARCHAR(150),
    github_url TEXT,
    linkedin_url TEXT,
    telegram_url TEXT,
    about_bio TEXT,
    skills JSON NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_credentials (
    username VARCHAR(150) NOT NULL PRIMARY KEY,
    password_hash TEXT NOT NULL,
    session_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_password_resets (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    username VARCHAR(150) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY admin_password_resets_expiry_idx (expires_at)
);

INSERT INTO site_settings (
    id, full_name, title, phone, email, location,
    github_url, linkedin_url, telegram_url, about_bio, skills
)
VALUES (
    1,
    'Tadele Aschale',
    'Web Developer | Full-Stack & Institutional Systems Developer',
    '+251 974213404',
    'tadeaschu1@gmail.com',
    'Dejen, Ethiopia',
    'https://github.com/tadeaschu1-arch/tadele.git',
    NULL,
    'https://t.me/Yenahune',
    'I build practical software that solves real institutional challenges, from university instructor evaluations to secondary school academic administration. My focus is on clean user interfaces, role-based access control, and dependable backend systems that make complex work easier for the people who use them.',
    JSON_ARRAY(
      JSON_OBJECT('category', 'Frontend', 'description', 'Accessible, responsive interfaces with a focus on clarity.', 'items', JSON_ARRAY('HTML5', 'CSS3', 'JavaScript', 'React', 'Tailwind CSS', 'Bootstrap')),
      JSON_OBJECT('category', 'Backend', 'description', 'Secure application logic and APIs built around real workflows.', 'items', JSON_ARRAY('PHP', 'Laravel', 'Node.js', 'Express')),
      JSON_OBJECT('category', 'Database / Deployment', 'description', 'Structured data and reliable deployment from development to production.', 'items', JSON_ARRAY('MySQL', 'PostgreSQL', 'MongoDB', 'Render', 'Git & GitHub')),
      JSON_OBJECT('category', 'Core Capabilities', 'description', 'Patterns that make institutional products useful and dependable.', 'items', JSON_ARRAY('RBAC', 'Multi-language UI (i18n)', 'Admin dashboards', 'Approval workflows'))
    )
)
ON DUPLICATE KEY UPDATE id = 1;

UPDATE site_settings
SET email = 'tadeaschu1@gmail.com'
WHERE id = 1 AND email = 'tadeleaschale076@gmail.com';

INSERT INTO projects (
    title, organization, description, image_url, tech_stack, features,
    live_url, github_url, display_order, is_published
)
SELECT seed.title, seed.organization, seed.description, seed.image_url,
       seed.tech_stack, seed.features, seed.live_url, seed.github_url,
       seed.display_order, TRUE
FROM (
    SELECT
        'Instructor Performance Evaluation System (IPES)' AS title,
        'Mekdela Amba University' AS organization,
        'A live web-based evaluation platform built for Mekdela Amba University to digitize and streamline instructor performance assessments.' AS description,
        'ipes-screenshot.png' AS image_url,
        JSON_ARRAY('Web Application', 'Role-Based Auth', 'Multi-Language') AS tech_stack,
        JSON_ARRAY('Login Portal', 'Multi-Language Support (EN)', 'Performance Evaluation Workflows') AS features,
        'https://ipes-1.onrender.com' AS live_url,
        'https://github.com/tadeaschu1-arch/tadele.git' AS github_url,
        1 AS display_order
    UNION ALL
    SELECT
        'Amhara Region — Secondary School Information Management System (SIMS)',
        'Secondary School Administration',
        'A comprehensive school management system with Vice Principal, Principal, and Registrar workspaces, teacher/subject assignments, and result approval workflows.',
        'enesse-screenshot.png',
        JSON_ARRAY('Full-Stack Web App', 'Admin Dashboard', 'Database'),
        JSON_ARRAY('Vice Principal Overview KPIs', 'Teacher & Subject Assignment', 'Final Result Approval Workflow'),
        '',
        'https://github.com/tadeaschu1-arch/tadele.git',
        2
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM projects);
