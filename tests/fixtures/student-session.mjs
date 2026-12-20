// Personal-schedule regression suites run as an already authenticated student.
// Student entrance, invalid accounts, logout and shared sign-in have a separate
// full-stack browser suite using the real Firebase adapter with mocked SDK I/O.
export async function authorizeStudentFixture(page){
 await page.route('**/student-account.js',route=>route.fulfill({contentType:'text/javascript',body:`
 const user={uid:'fixture-student',email:'fixture@student.uni-pr.edu',emailVerified:true};
 export const isStudentAccount=value=>value?.emailVerified===true&&value.email.endsWith('@student.uni-pr.edu');
 export const connectStudentAccount=async()=>({currentUser:()=>user,watch:callback=>{callback(user);return()=>{};},login:async()=>user,logout:async()=>{},timestamp:()=>({seconds:1}),read:async()=>null,save:async()=>{},stop:async()=>{},resolve:async item=>item});
 `}));
}
