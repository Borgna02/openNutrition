// A stand-in for the Open Food Facts API: serves the fixture products, 404 for anything else.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

const products = {}
for (const code of ['3017620422003', '5449000000996']) products[code] = readFileSync(new URL(`../tests/fixtures/off-${code}.json`, import.meta.url))
// Nutella's label allergens, for the allergen warning
const nutella = JSON.parse(products['3017620422003'])
nutella.product.allergens_tags = ['en:milk', 'en:nuts', 'en:soybeans']
products['3017620422003'] = JSON.stringify(nutella)
const port = Number(process.env.MOCK_OFF_PORT ?? 3299)
createServer((req, res) => {
  const m = /\/api\/v2\/product\/(\d+)\.json/.exec(req.url ?? '')
  if (m && products[m[1]]) {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(products[m[1]])
  }
  // the search service: its own field names, brands and categories as tag lists
  if (req.url?.startsWith('/search?')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    const hits = Object.values(products).map((b) => {
      const { brands, categories_tags, allergens_tags, ...p } = JSON.parse(b).product
      return { ...p, brands: String(brands ?? '').split(',').filter(Boolean).map((x) => 'xx:' + x.trim().toLowerCase().replace(/\s+/g, '-')), categories: categories_tags, allergens: allergens_tags }
    })
    return res.end(JSON.stringify({ hits, page: 1, count: hits.length }))
  }
  if (req.url === '/health') return res.end('ok')
  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ status: 0, status_verbose: 'product not found' }))
}).listen(port, () => console.log(`mock OFF on ${port}`))
