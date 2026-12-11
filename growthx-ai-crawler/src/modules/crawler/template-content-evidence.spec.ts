import { templateContentEvidence, TemplateContentPage } from './template-content-evidence';
const pages = (words: number[], template='SERVICE'): TemplateContentPage[] => words.map((wordCount,i)=>({url:`https://example.test/${i}`,template,wordCount,readable:true,publicContent:true}));
describe('within-site template content evidence',()=>{
 it('does not call uniformly short templates thin',()=>expect(templateContentEvidence(pages([50,60,70]))).toEqual([]));
 it('records cohort evidence for unusually light copy',()=>expect(templateContentEvidence(pages([40,400,500]))).toEqual([expect.objectContaining({wordCount:40,medianWords:400,cohortSize:3})]));
 it('does not compare unknown or small cohorts',()=>{expect(templateContentEvidence(pages([10,400]))).toEqual([]);expect(templateContentEvidence(pages([10,400,500],'OTHER'))).toEqual([]);});
 it('excludes unreadable and private pages',()=>expect(templateContentEvidence([...pages([40,400]),{...pages([500])[0],url:'https://example.test/private',publicContent:false}])).toEqual([]));
 it('never compares different templates',()=>expect(templateContentEvidence([...pages([20]),...pages([400,500],'BLOG')])).toEqual([]));
});
