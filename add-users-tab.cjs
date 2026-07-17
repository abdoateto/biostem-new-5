const fs = require('fs');
let code = fs.readFileSync('src/views/AdminPage.tsx', 'utf8');

// Add imports
code = code.replace("import React, { useState } from 'react';", "import React, { useState, useEffect } from 'react';\nimport { db } from '../lib/firebase';\nimport { collection, getDocs, doc, updateDoc } from 'firebase/firestore';\nimport { Profile } from '../types';");

// Add states inside component
const newStates = `
  const [users, setUsers] = useState<Profile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  useEffect(() => {
    if (activeTab === 'users') {
      loadUsers();
    }
  }, [activeTab]);

  async function loadUsers() {
    setLoadingUsers(true);
    try {
      const snap = await getDocs(collection(db, 'profiles'));
      setUsers(snap.docs.map(d => d.data() as Profile));
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingUsers(false);
    }
  }

  async function toggleUserRole(uid: string, currentRole?: string) {
    const newRole = currentRole === 'admin' ? 'student' : 'admin';
    try {
      await updateDoc(doc(db, 'profiles', uid), { role: newRole });
      setUsers(prev => prev.map(u => u.uid === uid ? { ...u, role: newRole } : u));
    } catch (e) {
      console.error(e);
      alert('حدث خطأ أثناء تحديث الصلاحيات');
    }
  }
`;

code = code.replace("  const [activeTab, setActiveTab] = useState<'taxonomy' | 'questions' | 'glossary' | 'stats' | 'users'>('questions');", "  const [activeTab, setActiveTab] = useState<'taxonomy' | 'questions' | 'glossary' | 'stats' | 'users'>('questions');\n" + newStates);


// Add the actual tab rendering
const userTabHTML = `
      {activeTab === 'users' && (
        <div className="bento-card p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="h-10 w-10 rounded-xl bg-purple-500/20 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-purple-400" />
            </div>
            <div>
              <h3 className="font-bold text-white tracking-tight">إدارة المستخدمين والصلاحيات</h3>
              <p className="text-xs text-slate-400">تحكم في صلاحيات الوصول للطلاب والمشرفين</p>
            </div>
          </div>
          
          {loadingUsers ? (
             <div className="text-center py-10 text-slate-400 text-sm">جاري تحميل المستخدمين...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="pb-3 px-4 font-medium">الاسم</th>
                    <th className="pb-3 px-4 font-medium">البريد الإلكتروني</th>
                    <th className="pb-3 px-4 font-medium">النقاط</th>
                    <th className="pb-3 px-4 font-medium">الصلاحية</th>
                    <th className="pb-3 px-4 font-medium">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.uid} className="border-b border-white/5 hover:bg-white/5 transition">
                      <td className="py-4 px-4 font-bold text-white">{u.displayName}</td>
                      <td className="py-4 px-4 text-slate-400">{u.email}</td>
                      <td className="py-4 px-4 text-purple-400 font-bold">{u.performancePoints}</td>
                      <td className="py-4 px-4">
                        {u.role === 'admin' ? (
                          <span className="px-2 py-1 rounded bg-purple-500/20 text-purple-400 text-xs font-bold">مشرف</span>
                        ) : (
                          <span className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-xs font-bold">طالب</span>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <button 
                          onClick={() => toggleUserRole(u.uid, u.role)}
                          className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 transition text-xs font-bold text-white"
                        >
                          {u.role === 'admin' ? 'إلغاء الإشراف' : 'ترقية لمشرف'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">لا يوجد مستخدمين بعد</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
`;

code = code.replace("{activeTab === 'stats' && (", userTabHTML + "\n      {activeTab === 'stats' && (");

fs.writeFileSync('src/views/AdminPage.tsx', code);
