'use strict';
// Which of this app's keywords are tracked by SkillScope (and under which SkillScope id).
const MAP = {
  'ai-agents': 'ai-agents', llm: 'llm-apps', rag: 'rag', 'vector-db': 'rag', langchain: 'langchain', llamaindex: 'langchain', mcp: 'mcp', n8n: 'n8n',
  zapier: 'zapier-make', 'make-com': 'zapier-make', chatbot: 'chatbot', 'openai-api': 'openai-api', gemini: 'gemini-claude', claude: 'gemini-claude',
  'prompt-engineering': 'prompt-eng', 'machine-learning': 'ml', 'deep-learning': 'ml', 'computer-vision': 'cv', speech: 'voice-ai',
  react: 'react', nextjs: 'nextjs', vue: 'vue', angular: 'angular', nodejs: 'nodejs', typescript: 'typescript', tailwind: 'tailwind', django: 'django', fastapi: 'fastapi',
  laravel: 'laravel', php: 'laravel', wordpress: 'wordpress', 'wordpress-theme': 'wordpress', elementor: 'wordpress', woocommerce: 'wordpress', shopify: 'shopify',
  supabase: 'supabase', firebase: 'supabase', saas: 'saas', 'react-native': 'react-native', flutter: 'flutter', electron: 'electron', 'chrome-extension': 'chrome-ext',
  python: 'python', 'web-scraping': 'scraping', selenium: 'browser-auto', playwright: 'browser-auto', 'data-analysis': 'data-analysis', pandas: 'data-analysis',
  'power-bi': 'powerbi', tableau: 'powerbi', testing: 'qa-testing', docker: 'docker', kubernetes: 'docker', aws: 'aws', go: 'go', rust: 'rust', blockchain: 'web3', unity: 'unity',
};

// SkillScope ids -> readable name (for the "same as SkillScope" label)
const SS_NAMES = {
  'ai-agents': 'AI Agents', 'llm-apps': 'AI Integration (LLM apps)', rag: 'RAG / Vector databases', langchain: 'LangChain / LangGraph', mcp: 'MCP servers', n8n: 'n8n automation',
  'zapier-make': 'Zapier / Make automation', chatbot: 'AI Chatbot development', 'voice-ai': 'Voice AI agents', 'openai-api': 'OpenAI / ChatGPT API', 'gemini-claude': 'Gemini / Claude API',
  'prompt-eng': 'Prompt engineering', ml: 'Machine learning', cv: 'Computer vision', react: 'React', nextjs: 'Next.js', vue: 'Vue / Nuxt', angular: 'Angular', nodejs: 'Node.js / Express',
  typescript: 'TypeScript', tailwind: 'Tailwind CSS', django: 'Django', fastapi: 'FastAPI', laravel: 'Laravel / PHP', wordpress: 'WordPress', shopify: 'Shopify / E-commerce dev',
  supabase: 'Supabase / Firebase', saas: 'AI SaaS development', 'react-native': 'React Native', flutter: 'Flutter', electron: 'Desktop apps (Electron / Tauri)', 'chrome-ext': 'Chrome extensions',
  python: 'Python', scraping: 'Web scraping', 'browser-auto': 'Browser automation', 'data-analysis': 'Data analysis', powerbi: 'Power BI / dashboards', 'qa-testing': 'Software testing / QA',
  docker: 'Docker / DevOps', aws: 'AWS / Cloud', go: 'Go', rust: 'Rust', web3: 'Web3', unity: 'Unity',
};

function ssIdFor(keywordId) { return MAP[keywordId] || null; }

module.exports = { MAP, SS_NAMES, ssIdFor };
