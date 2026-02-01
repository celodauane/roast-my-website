interface Env {
  AI: Ai;
}

interface AnalysisResult {
  url: string;
  title: string;
  description: string;
  headings: { h1: number; h2: number; h3: number };
  wordCount: number;
  imageCount: number;
  linkCount: number;
  hasHttps: boolean;
  hasFavicon: boolean;
  hasViewport: boolean;
  hasOgTags: boolean;
  loadTimeMs: number;
  pageSize: number;
  issues: string[];
}

async function analyzeWebsite(url: string): Promise<AnalysisResult> {
  const startTime = Date.now();
  
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'RoastBot/1.0 (https://roast-my-website.pages.dev)',
      'Accept': 'text/html',
    },
    redirect: 'follow',
  });
  
  const loadTimeMs = Date.now() - startTime;
  const html = await response.text();
  const pageSize = new TextEncoder().encode(html).length;
  
  // Parse basic elements
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : '';
  
  const descMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i);
  const description = descMatch ? descMatch[1].trim() : '';
  
  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  const h2Count = (html.match(/<h2[\s>]/gi) || []).length;
  const h3Count = (html.match(/<h3[\s>]/gi) || []).length;
  
  const textContent = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                          .replace(/<[^>]+>/g, ' ')
                          .replace(/\s+/g, ' ');
  const wordCount = textContent.split(' ').filter(w => w.length > 2).length;
  
  const imageCount = (html.match(/<img[\s>]/gi) || []).length;
  const linkCount = (html.match(/<a[\s>]/gi) || []).length;
  
  const hasHttps = url.startsWith('https://');
  const hasFavicon = /<link[^>]*rel=["'](?:shortcut )?icon["']/i.test(html);
  const hasViewport = /<meta[^>]*name=["']viewport["']/i.test(html);
  const hasOgTags = /<meta[^>]*property=["']og:/i.test(html);
  
  const issues: string[] = [];
  if (!title) issues.push('Missing page title');
  if (!description) issues.push('Missing meta description');
  if (h1Count === 0) issues.push('No H1 heading found');
  if (h1Count > 1) issues.push('Multiple H1 headings');
  if (!hasHttps) issues.push('Not using HTTPS');
  if (!hasFavicon) issues.push('Missing favicon');
  if (!hasViewport) issues.push('Missing viewport meta tag');
  if (!hasOgTags) issues.push('Missing Open Graph tags');
  if (pageSize > 500000) issues.push('Page is over 500KB');
  if (loadTimeMs > 3000) issues.push('Slow load time');
  
  return {
    url,
    title,
    description,
    headings: { h1: h1Count, h2: h2Count, h3: h3Count },
    wordCount,
    imageCount,
    linkCount,
    hasHttps,
    hasFavicon,
    hasViewport,
    hasOgTags,
    loadTimeMs,
    pageSize,
    issues,
  };
}

async function generateRoast(analysis: AnalysisResult, env: Env): Promise<string> {
  const prompt = `You are a brutally honest, sarcastic website critic. Your job is to roast websites in a funny but insightful way. Be savage but constructive underneath the humor.

Analyze this website data and write a scathing roast:

URL: ${analysis.url}
Title: "${analysis.title || '(none)'}"
Description: "${analysis.description || '(none)'}"
Headings: ${analysis.headings.h1} H1s, ${analysis.headings.h2} H2s, ${analysis.headings.h3} H3s
Word count: ${analysis.wordCount}
Images: ${analysis.imageCount}
Links: ${analysis.linkCount}
HTTPS: ${analysis.hasHttps ? 'Yes' : 'No'}
Favicon: ${analysis.hasFavicon ? 'Yes' : 'No'}
Mobile viewport: ${analysis.hasViewport ? 'Yes' : 'No'}
Open Graph tags: ${analysis.hasOgTags ? 'Yes' : 'No'}
Load time: ${analysis.loadTimeMs}ms
Page size: ${Math.round(analysis.pageSize / 1024)}KB
Issues found: ${analysis.issues.length > 0 ? analysis.issues.join(', ') : 'None obvious'}

Write a roast with these sections:
1. 🔥 FIRST IMPRESSION (one brutal opening line)
2. 💀 DESIGN CRIMES (comment on apparent structure/organization)
3. 📝 CONTENT CRINGE (comment on the text/messaging)
4. ⚙️ TECHNICAL TRAGEDY (the actual issues)
5. 🏆 FINAL VERDICT (score out of 10 and a memorable one-liner)

Be funny, use emojis, keep it under 300 words. Make it shareable.`;

  const response = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 800,
  });

  return (response as { response: string }).response || 'Failed to generate roast. The website broke our AI.';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    
    // Handle CORS
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }
    
    // API endpoint
    if (url.pathname === '/api/roast' && request.method === 'POST') {
      try {
        const body = await request.json() as { url?: string };
        let targetUrl = body.url?.trim();
        
        if (!targetUrl) {
          return Response.json({ error: 'URL is required' }, { status: 400 });
        }
        
        // Add https if missing
        if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
          targetUrl = 'https://' + targetUrl;
        }
        
        // Validate URL
        try {
          new URL(targetUrl);
        } catch {
          return Response.json({ error: 'Invalid URL' }, { status: 400 });
        }
        
        const analysis = await analyzeWebsite(targetUrl);
        const roast = await generateRoast(analysis, env);
        
        return Response.json({
          url: targetUrl,
          roast,
          analysis: {
            title: analysis.title,
            loadTimeMs: analysis.loadTimeMs,
            pageSize: analysis.pageSize,
            issueCount: analysis.issues.length,
          },
        }, {
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
        
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return Response.json({ error: `Failed to roast: ${message}` }, { 
          status: 500,
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
      }
    }
    
    // Let assets handle everything else
    return new Response('Not found', { status: 404 });
  },
};
