import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,existsSync} from 'node:fs';
test('no external contact links, personal emails, or broken root asset references',()=>{
  let files=readdirSync('.').filter(f=>/\.(html|js|css|svg)$/.test(f));
  for (const f of files){
    const text=readFileSync(f,'utf8');
    assert.doesNotMatch(text,/[\w.+'-]+@[\w.-]+\.[A-Za-z]{2,}/,f);
    assert.doesNotMatch(text,/https?:\/\/(?:t\.me|vk\.me|vk\.ru|instagram\.com|www\.instagram\.com)/i,f);
    assert.doesNotMatch(text,/(?:src|href)="\/(?!\/)/,f);
    if(f.endsWith('.html'))for(const m of text.matchAll(/(?:src|href)="([^"#?]+)(?:[^"]*)"/g)){
      const v=m[1];if(/^(?:https?:|data:)/.test(v))continue; assert.ok(existsSync(v),f+' -> '+v);
    }
  }
});
