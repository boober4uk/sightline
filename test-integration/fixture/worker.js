chrome.cookies.onChanged.addListener(()=>{});
chrome.cookies.set({url:'https://example.test/',name:'sightline_test',value:'synthetic',secure:true}).catch(()=>{});
