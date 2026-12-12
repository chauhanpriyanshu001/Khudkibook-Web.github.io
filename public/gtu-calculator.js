(function () {
  'use strict';

  const GRADES = [
    { code: 'O', points: 10 },
    { code: 'A+', points: 9 },
    { code: 'A', points: 8 },
    { code: 'B+', points: 7 },
    { code: 'B', points: 6 },
    { code: 'C', points: 5 },
    { code: 'D', points: 4 },
    { code: 'F', points: 0 }
  ];

  const I18N = {
    en: {
      'page.title': 'GTU Calculator — CGPA, CPI, SPI & Percentage',
      'page.heading': 'GTU Calculator',
      'page.subheading': 'CGPA, CPI, SPI and percentage — in your language.',
      'crumbs.home': 'Home',
      'hero.badge': 'Free · No login · Private',
      'hero.title': 'GTU CGPA, CPI & SPI Calculator',
      'hero.lead': 'Convert your GTU CGPA, CPI or SPI to percentage with the official formula, or work out your semester SPI and cumulative score from grades and credits. Everything runs in your browser — no sign-up, no upload, and no data stored.',
      'hero.formula': 'Official formula',
      'hero.formulaValue': 'Percentage = (CPI/CGPA − 0.5) × 10',
      'hero.bands': 'Class bands',
      'hero.bandsValue': 'Pass · Second · First · Distinction',
      'hero.private': 'In-browser only',
      'hero.privateValue': 'Your marks stay on your device',
      'lang.label': 'Language',
      'tabs.convert': 'CGPA ↔ Percentage',
      'tabs.index': 'SPI & CPI',
      'convert.heading': 'CGPA / CPI / SPI to percentage',
      'convert.lead': 'GTU uses one conversion for all three scores: subtract 0.5, then multiply by 10. Use the reverse direction when a form asks you for a score but you only know your percentage.',
      'convert.dir.toPercent': 'Score → Percentage',
      'convert.dir.toScore': 'Percentage → Score',
      'convert.label.score': 'CPI / CGPA / SPI (0–10)',
      'convert.label.percent': 'Percentage (0–100)',
      'convert.hint.score': 'Enter the number printed on your GTU marksheet.',
      'convert.hint.percent': 'Enter the percentage you need to convert back.',
      'convert.calculate': 'Calculate',
      'convert.reset': 'Reset',
      'convert.example': 'Try 8.0',
      'convert.resultTitle': 'Your result',
      'common.copy': 'Copy result',
      'copy.ok': 'Copied',
      'copy.fail': 'Copy failed',
      'index.heading': 'SPI / CPI calculator',
      'index.lead': 'SPI is a credit-weighted average of one semester’s grades. CPI averages every completed semester; GTU uses the last four semesters for degree CGPA.',
      'index.mode.subjects': 'From subjects & grades',
      'index.mode.semesters': 'From semester SPI',
      'index.subjectNote': 'Enter each subject’s credits and grade. The name is optional.',
      'index.semesterNote': 'Enter each semester’s SPI and total credits.',
      'index.addSubject': 'Add subject',
      'index.addSemester': 'Add semester',
      'index.loadExample': 'Load example',
      'index.lastFour': 'Use last 4 semesters (CGPA)',
      'index.resultTitle': 'Your result',
      'index.nameHeader': 'Subject',
      'index.creditsHeader': 'Credits',
      'index.gradeHeader': 'Grade',
      'index.semHeader': 'Semester',
      'index.spiHeader': 'SPI',
      'index.namePlaceholder': 'Subject (optional)',
      'index.semPlaceholder': 'Sem 1',
      'index.remove': 'Remove row',
      'index.detailSubjects': 'SPI is the credit-weighted average of this semester’s grades.',
      'index.detailSemestersAll': 'CPI is the credit-weighted average of all semesters entered.',
      'index.detailSemestersLast4': 'CGPA uses the last four semesters, as GTU does for degree classification.',
      'grades.heading': 'GTU 10-point grade scale',
      'grades.lead': 'These are the common CBCS grade points used in the calculator. Check your own scheme’s regulations because pass bands and grade names can differ by programme and admission year.',
      'grades.grade': 'Grade',
      'grades.points': 'Grade point',
      'grades.rough': 'Approx. marks',
      'grades.o': 'Outstanding · 90%+',
      'grades.aplus': 'Excellent · 80–89%',
      'grades.a': 'Good · 70–79%',
      'grades.bplus': 'Above average · 60–69%',
      'grades.b': 'Average · 50–59%',
      'grades.c': 'Pass · 45–49%',
      'grades.d': 'Pass · 40–44%',
      'grades.f': 'Fail',
      'grades.note': 'The grade scale feeds into SPI and CPI. The conversion to percentage is separate and always uses (score − 0.5) × 10, never score × 10 or score × 9.5.',
      'guide.formula.heading': 'GTU CGPA to percentage: formula and examples',
      'guide.formula.p1': 'GTU Notification No. 1/2012 defines Percentage Marks = (CPI or CGPA − 0.5) × 10. The same rule is used for SPI, CPI and CGPA, so a CGPA of 8.0 becomes 75%, not 80% or 76%. Most placement, scholarship and higher-study forms expect this percentage.',
      'guide.formula.p2': 'Use the reverse calculation when a form asks for a 10-point score: Percentage ÷ 10 + 0.5. For example, 75% becomes 8.0. Scores below 0.5 produce a negative value under the raw formula; this page shows 0% and explains that note in the result.',
      'guide.table.intro': 'Quick reference: CGPA/CPI to percentage',
      'guide.table.score': 'CGPA / CPI',
      'guide.table.percent': 'Percentage',
      'guide.table.class': 'Equivalent class',
      'guide.index.heading': 'GTU SPI and CPI calculator: how scores are worked out',
      'guide.index.p1': 'SPI is the credit-weighted average of one semester: multiply each grade point by its credits, add the results, then divide by total credits. CPI repeats that calculation across all completed semesters. For degree classification, GTU uses the last four semesters as CGPA.',
      'guide.index.p2': 'Use the subject mode above when you know grades and credits. Use the semester mode when your marksheet already lists SPI for each term. Tick “Use last 4 semesters” only when a form asks specifically for CGPA rather than CPI.',
      'guide.use.heading': 'How to use this GTU calculator safely',
      'guide.use.p1': 'Enter the score exactly as printed on your GTU marksheet, choose the direction you need, and copy the result with its working line. Keep the notification number handy if the receiver asks how the percentage was derived.',
      'guide.use.p2': 'This tool is for quick estimates and form filling. For jobs, government applications or foreign admissions, confirm the final percentage on your marksheet or ask your college exam section for an official conversion certificate.',
      'keywords.heading': 'GTU calculator keywords this page covers',
      'keywords.lead': 'Students look for these terms before filling placement, scholarship and higher-study forms. The tools and guides here cover all of them.',
      'faq.heading': 'Frequently asked questions',
      'faq.q1': 'What is the official GTU CGPA to percentage formula?',
      'faq.a1': 'GTU Notification No. 1/2012 says <strong>Percentage Marks = (CPI or CGPA − 0.5) × 10</strong>. The same rule applies to SPI, CPI and CGPA.',
      'faq.q2': 'Is CGPA × 10 or CGPA × 9.5 correct for GTU?',
      'faq.a2': 'Neither. The generic 9.5 multiplier belongs to other systems. GTU has its own notified formula: subtract 0.5 first, then multiply by 10. A CGPA of 8.0 is 75%, not 80%.',
      'faq.q3': 'What is the difference between SPI, CPI and CGPA?',
      'faq.a3': '<strong>SPI</strong> is one semester. <strong>CPI</strong> is the credit-weighted average of all completed semesters. For courses longer than two years, <strong>CGPA</strong> is based on the last four semesters.',
      'faq.q4': 'Can I use this result instead of an official GTU certificate?',
      'faq.a4': 'No. This is a quick estimate for forms and planning. For jobs, government applications or foreign admissions, use the percentage on your marksheet or request an official conversion certificate from GTU or your college exam section.',
      'faq.q5': 'Can I use this page in Hindi or Gujarati?',
      'faq.a5': 'Yes. Use the language buttons at the top. All labels, instructions and answers switch between English, Hindi and Gujarati, and your choice is remembered on this device.',
      'faq.q6': 'What percentage is 8.0 CGPA at GTU?',
      'faq.a6': 'Using the official GTU formula, CGPA 8.0 = (8.0 − 0.5) × 10 = 75%. It is not 80% or 76%.',
      'faq.q7': 'How is GTU SPI calculated from grades and credits?',
      'faq.a7': 'Multiply the grade point for each subject by its credits, add the products, then divide by total credits. That result is SPI; applying the same method across all semesters gives CPI.',
      'related.heading': 'Go deeper on Khudkibook',
      'related.cgpa': 'CGPA to percentage guide — formula, table and certificate steps',
      'related.spi': 'SPI & CPI guide — full worked example',
      'related.improve': 'How to improve your GTU CPI',
      'related.notice': 'Official GTU Notification 1/2012 (PDF)',
      'disclaimer': 'This calculator is an estimate, not an official GTU record. Grade bands and credit rules can vary by scheme and admission year. Always confirm the final number from your marksheet or the official circular before submitting it to an employer or university.',
      'errors.score': 'Enter a valid score between 0 and 10.',
      'errors.percent': 'Enter a valid percentage between 0 and 100.',
      'errors.credits': 'Check credits: use a number greater than 0.',
      'errors.spi': 'Check SPI values: each must be between 0 and 10.',
      'errors.rows': 'Add at least one row with valid credits.',
      'class.distinction': 'First Class with Distinction',
      'class.first': 'First Class',
      'class.second': 'Second Class',
      'class.pass': 'Pass Class',
      'result.percent': 'Equivalent percentage',
      'result.class': 'Equivalent class',
      'result.totalCredits': 'Total credits',
      'result.spi': 'SPI (this semester)',
      'result.cpi': 'CPI (all semesters)',
      'result.cgpa': 'CGPA (last four semesters)',
      'result.workingPercent': 'Working: ({score} − 0.5) × 10 = {percent}%',
      'result.workingScore': 'Working: ({percent} ÷ 10) + 0.5 = {score}',
      'result.workingSpi': 'Working: Σ(grade point × credits) ÷ Σcredits = {weighted} ÷ {credits}',
      'result.workingCpi': 'Working: Σ(SPI × credits) ÷ Σcredits = {weighted} ÷ {credits}',
      'result.extraSemesters': 'You entered {n} semesters; CGPA uses the last 4.',
      'result.clamped': 'Scores below 0.5 give a negative value with GTU’s formula; shown as 0% here.'
    },
    hi: {
      'page.title': 'GTU कैलकुलेटर — CGPA, CPI, SPI और प्रतिशत',
      'page.heading': 'GTU कैलकुलेटर',
      'page.subheading': 'CGPA, CPI, SPI और प्रतिशत — आपकी भाषा में।',
      'crumbs.home': 'होम',
      'hero.badge': 'मुफ़्त · बिना लॉगिन · निजी',
      'hero.title': 'GTU CGPA, CPI और SPI कैलकुलेटर',
      'hero.lead': 'GTU के आधिकारिक सूत्र से अपने CGPA, CPI या SPI को प्रतिशत में बदलें, या ग्रेड और क्रेडिट से सेमेस्टर SPI व संचयी स्कोर निकालें। सब कुछ आपके ब्राउज़र में चलता है — कोई साइन-अप, अपलोड या डेटा संग्रहण नहीं।',
      'hero.formula': 'आधिकारिक सूत्र',
      'hero.formulaValue': 'प्रतिशत = (CPI/CGPA − 0.5) × 10',
      'hero.bands': 'कक्षा श्रेणियाँ',
      'hero.bandsValue': 'पास · दूसरी कक्षा · प्रथम कक्षा · विशेषता सहित प्रथम',
      'hero.private': 'केवल ब्राउज़र में',
      'hero.privateValue': 'आपके अंक आपके डिवाइस पर रहते हैं',
      'lang.label': 'भाषा',
      'tabs.convert': 'CGPA ↔ प्रतिशत',
      'tabs.index': 'SPI और CPI',
      'convert.heading': 'CGPA / CPI / SPI को प्रतिशत में बदलें',
      'convert.lead': 'GTU तीनों स्कोर के लिए एक ही सूत्र इस्तेमाल करता है: 0.5 घटाएँ, फिर 10 से गुणा करें। जब फ़ॉर्म स्कोर माँगे और आपके पास केवल प्रतिशत हो, तो उल्टी दिशा चुनें।',
      'convert.dir.toPercent': 'स्कोर → प्रतिशत',
      'convert.dir.toScore': 'प्रतिशत → स्कोर',
      'convert.label.score': 'CPI / CGPA / SPI (0–10)',
      'convert.label.percent': 'प्रतिशत (0–100)',
      'convert.hint.score': 'अपने GTU मार्कशीट पर छपा अंक दर्ज करें।',
      'convert.hint.percent': 'वह प्रतिशत दर्ज करें जिसे आप स्कोर में बदलना चाहते हैं।',
      'convert.calculate': 'गणना करें',
      'convert.reset': 'रीसेट',
      'convert.example': '8.0 आज़माएँ',
      'convert.resultTitle': 'आपका परिणाम',
      'common.copy': 'परिणाम कॉपी करें',
      'copy.ok': 'कॉपी हो गया',
      'copy.fail': 'कॉपी नहीं हो सका',
      'index.heading': 'SPI / CPI कैलकुलेटर',
      'index.lead': 'SPI एक सेमेस्टर के ग्रेड का क्रेडिट-भारित औसत है। CPI सभी पूरे सेमेस्टरों का औसत है; डिग्री CGPA के लिए GTU आख़िरी चार सेमेस्टर लेता है।',
      'index.mode.subjects': 'विषय और ग्रेड से',
      'index.mode.semesters': 'सेमेस्टर SPI से',
      'index.subjectNote': 'हर विषय के क्रेडिट और ग्रेड दर्ज करें। नाम वैकल्पिक है।',
      'index.semesterNote': 'हर सेमेस्टर की SPI और कुल क्रेडिट दर्ज करें।',
      'index.addSubject': 'विषय जोड़ें',
      'index.addSemester': 'सेमेस्टर जोड़ें',
      'index.loadExample': 'उदाहरण भरें',
      'index.lastFour': 'आख़िरी 4 सेमेस्टर (CGPA) इस्तेमाल करें',
      'index.resultTitle': 'आपका परिणाम',
      'index.nameHeader': 'विषय',
      'index.creditsHeader': 'क्रेडिट',
      'index.gradeHeader': 'ग्रेड',
      'index.semHeader': 'सेमेस्टर',
      'index.spiHeader': 'SPI',
      'index.namePlaceholder': 'विषय (वैकल्पिक)',
      'index.semPlaceholder': 'सेम 1',
      'index.remove': 'पंक्ति हटाएँ',
      'index.detailSubjects': 'SPI इस सेमेस्टर के ग्रेड का क्रेडिट-भारित औसत है।',
      'index.detailSemestersAll': 'CPI दर्ज किए गए सभी सेमेस्टरों का क्रेडिट-भारित औसत है।',
      'index.detailSemestersLast4': 'CGPA आख़िरी चार सेमेस्टर पर आधारित है, जैसे GTU डिग्री वर्गीकरण में करता है।',
      'grades.heading': 'GTU 10-अंक ग्रेड स्केल',
      'grades.lead': 'कैलकुलेटर में सामान्य CBCS ग्रेड अंक इस्तेमाल होते हैं। अपनी योजना के नियम ज़रूर देखें क्योंकि पास बैंड और ग्रेड नाम कार्यक्रम व प्रवेश वर्ष के अनुसार बदल सकते हैं।',
      'grades.grade': 'ग्रेड',
      'grades.points': 'ग्रेड अंक',
      'grades.rough': 'लगभग अंक',
      'grades.o': 'उत्कृष्ट · 90%+',
      'grades.aplus': 'शानदार · 80–89%',
      'grades.a': 'अच्छा · 70–79%',
      'grades.bplus': 'औसत से ऊपर · 60–69%',
      'grades.b': 'औसत · 50–59%',
      'grades.c': 'पास · 45–49%',
      'grades.d': 'पास · 40–44%',
      'grades.f': 'फ़ेल',
      'grades.note': 'ग्रेड स्केल SPI और CPI में जाता है। प्रतिशत में बदलाव अलग है और हमेशा (स्कोर − 0.5) × 10 से होता है, स्कोर × 10 या × 9.5 से नहीं।',
      'guide.formula.heading': 'GTU CGPA से प्रतिशत: सूत्र और उदाहरण',
      'guide.formula.p1': 'GTU सूचना क्र. 1/2012 में प्रतिशत अंक = (CPI या CGPA − 0.5) × 10 बताया गया है। यही नियम SPI, CPI और CGPA पर लागू होता है, इसलिए CGPA 8.0 से 75% बनता है, 80% या 76% नहीं। प्लेसमेंट, छात्रवृत्ति और उच्च शिक्षा के अधिकांश फ़ॉर्म यही प्रतिशत माँगते हैं।',
      'guide.formula.p2': 'जब फ़ॉर्म 10-अंक स्कोर माँगे, तो उल्टा सूत्र इस्तेमाल करें: प्रतिशत ÷ 10 + 0.5। उदाहरण के लिए 75% से 8.0 बनता है। 0.5 से कम स्कोर पर कच्चे सूत्र से ऋणात्मक मान आता है; यह पेज ऐसे मान के लिए 0% दिखाता है और परिणाम में यह टिप्पणी जोड़ता है।',
      'guide.table.intro': 'त्वरित संदर्भ: CGPA/CPI से प्रतिशत',
      'guide.table.score': 'CGPA / CPI',
      'guide.table.percent': 'प्रतिशत',
      'guide.table.class': 'समतुल्य कक्षा',
      'guide.index.heading': 'GTU SPI और CPI कैलकुलेटर: स्कोर कैसे निकाले जाते हैं',
      'guide.index.p1': 'SPI एक सेमेस्टर का क्रेडिट-भारित औसत है: हर ग्रेड अंक को उसके क्रेडिट से गुणा करें, योग करें और कुल क्रेडिट से भाग दें। CPI यह गणना सभी पूरे सेमेस्टरों पर दोहराता है। डिग्री वर्गीकरण के लिए GTU आख़िरी चार सेमेस्टर का CGPA लेता है।',
      'guide.index.p2': 'जब आपको ग्रेड और क्रेडिट पता हों, तो ऊपर विषय मोड चुनें। जब मार्कशीट में हर सेमेस्टर की SPI पहले से दी हो, तो सेमेस्टर मोड चुनें। “आख़िरी 4 सेमेस्टर इस्तेमाल करें” केवल तब चुनें जब फ़ॉर्म CGPA के लिए पूछे, CPI के लिए नहीं।',
      'guide.use.heading': 'इस GTU कैलकुलेटर का सुरक्षित उपयोग',
      'guide.use.p1': 'अंक अपने GTU मार्कशीट पर छपे अनुसार दर्ज करें, आवश्यक दिशा चुनें और गणना-पंक्ति सहित परिणाम कॉपी करें। यदि प्राप्तकर्ता पूछे कि प्रतिशत कैसे निकाला गया, तो सूचना क्रमांक अपने पास रखें।',
      'guide.use.p2': 'यह टूल त्वरित अनुमान और फ़ॉर्म भरने के लिए है। नौकरी, सरकारी आवेदन या विदेश में प्रवेश के लिए अंतिम प्रतिशत अपनी मार्कशीट से जाँचें या कॉलेज परीक्षा विभाग से आधिकारिक रूपांतरण प्रमाणपत्र माँगें।',
      'keywords.heading': 'यह पेज इन GTU कैलकुलेटर खोज शब्दों को कवर करता है',
      'keywords.lead': 'प्लेसमेंट, छात्रवृत्ति और उच्च शिक्षा फ़ॉर्म भरने से पहले विद्यार्थी इन शब्दों को खोजते हैं। यहाँ के टूल और गाइड इन सबको कवर करते हैं।',
      'faq.heading': 'अक्सर पूछे जाने वाले प्रश्न',
      'faq.q1': 'GTU CGPA को प्रतिशत में बदलने का आधिकारिक सूत्र क्या है?',
      'faq.a1': 'GTU सूचना क्र. 1/2012 में कहा गया है <strong>प्रतिशत अंक = (CPI या CGPA − 0.5) × 10</strong>। यही नियम SPI, CPI और CGPA पर लागू होता है।',
      'faq.q2': 'क्या GTU के लिए CGPA × 10 या × 9.5 सही है?',
      'faq.a2': 'दोनों नहीं। सामान्य 9.5 गुणक अन्य प्रणालियों का है। GTU का अपना सूचित सूत्र है: पहले 0.5 घटाएँ, फिर 10 से गुणा करें। CGPA 8.0 का अर्थ 80% नहीं, 75% है।',
      'faq.q3': 'SPI, CPI और CGPA में क्या अंतर है?',
      'faq.a3': '<strong>SPI</strong> एक सेमेस्टर है। <strong>CPI</strong> सभी पूरे सेमेस्टरों का क्रेडिट-भारित औसत है। दो वर्ष से लंबे पाठ्यक्रमों में <strong>CGPA</strong> आख़िरी चार सेमेस्टर पर आधारित है।',
      'faq.q4': 'क्या मैं इस परिणाम का इस्तेमाल आधिकारिक GTU प्रमाणपत्र की जगह कर सकता हूँ?',
      'faq.a4': 'नहीं। यह फ़ॉर्म और योजना के लिए एक त्वरित अनुमान है। नौकरी, सरकारी आवेदन या विदेश में प्रवेश के लिए अपने मार्कशीट का प्रतिशत इस्तेमाल करें या GTU/कॉलेज परीक्षा विभाग से आधिकारिक रूपांतरण प्रमाणपत्र माँगें।',
      'faq.q5': 'क्या मैं यह पेज हिंदी या गुजराती में इस्तेमाल कर सकता हूँ?',
      'faq.a5': 'हाँ। ऊपर दिए गए भाषा बटन इस्तेमाल करें। सभी लेबल, निर्देश और उत्तर अंग्रेज़ी, हिंदी और गुजराती में बदल जाते हैं, और आपकी पसंद इस डिवाइस पर याद रखी जाती है।',
      'faq.q6': 'GTU में CGPA 8.0 का प्रतिशत कितना है?',
      'faq.a6': 'GTU के आधिकारिक सूत्र से CGPA 8.0 = (8.0 − 0.5) × 10 = 75% है। इसे 80% या 76% नहीं लिखना चाहिए।',
      'faq.q7': 'GTU SPI को ग्रेड और क्रेडिट से कैसे निकालते हैं?',
      'faq.a7': 'हर विषय के ग्रेड अंक को क्रेडिट से गुणा करें, सभी उत्पादों का योग करें और कुल क्रेडिट से भाग दें। यही SPI है; उसी विधि को सभी सेमेस्टरों पर लागू करने पर CPI मिलता है।',
      'related.heading': 'Khudkibook पर और पढ़ें',
      'related.cgpa': 'CGPA से प्रतिशत गाइड — सूत्र, तालिका और प्रमाणपत्र के चरण',
      'related.spi': 'SPI और CPI गाइड — पूरा हल किया उदाहरण',
      'related.improve': 'अपनी GTU CPI कैसे बढ़ाएँ',
      'related.notice': 'आधिकारिक GTU सूचना 1/2012 (PDF)',
      'disclaimer': 'यह कैलकुलेटर एक अनुमान है, आधिकारिक GTU रिकॉर्ड नहीं। ग्रेड बैंड और क्रेडिट नियम योजना व प्रवेश वर्ष के अनुसार बदल सकते हैं। नियोक्ता या विश्वविद्यालय को भेजने से पहले अंतिम अंक अपने मार्कशीट या आधिकारिक परिपत्र से ज़रूर मिलाएँ।',
      'errors.score': 'कृपया 0 और 10 के बीच मान्य स्कोर दर्ज करें।',
      'errors.percent': 'कृपया 0 और 100 के बीच मान्य प्रतिशत दर्ज करें।',
      'errors.credits': 'क्रेडिट जाँचें: 0 से बड़ी संख्या दर्ज करें।',
      'errors.spi': 'SPI जाँचें: हर मान 0 और 10 के बीच होना चाहिए।',
      'errors.rows': 'कम से कम एक पंक्ति में मान्य क्रेडिट दर्ज करें।',
      'class.distinction': 'विशेषता सहित प्रथम कक्षा',
      'class.first': 'प्रथम कक्षा',
      'class.second': 'दूसरी कक्षा',
      'class.pass': 'पास कक्षा',
      'result.percent': 'समतुल्य प्रतिशत',
      'result.class': 'समतुल्य कक्षा',
      'result.totalCredits': 'कुल क्रेडिट',
      'result.spi': 'SPI (यह सेमेस्टर)',
      'result.cpi': 'CPI (सभी सेमेस्टर)',
      'result.cgpa': 'CGPA (आख़िरी चार सेमेस्टर)',
      'result.workingPercent': 'गणना: ({score} − 0.5) × 10 = {percent}%',
      'result.workingScore': 'गणना: ({percent} ÷ 10) + 0.5 = {score}',
      'result.workingSpi': 'गणना: Σ(ग्रेड अंक × क्रेडिट) ÷ Σक्रेडिट = {weighted} ÷ {credits}',
      'result.workingCpi': 'गणना: Σ(SPI × क्रेडिट) ÷ Σक्रेडिट = {weighted} ÷ {credits}',
      'result.extraSemesters': 'आपने {n} सेमेस्टर दर्ज किए; CGPA आख़िरी 4 का इस्तेमाल करता है।',
      'result.clamped': 'स्कोर 0.5 से कम होने पर GTU के सूत्र से ऋणात्मक मान आता है; यहाँ 0% दिखाया गया है।'
    },
    gu: {
      'page.title': 'GTU કેલ્કુલેટર — CGPA, CPI, SPI અને ટકાવારી',
      'page.heading': 'GTU કેલ્કુલેટર',
      'page.subheading': 'CGPA, CPI, SPI અને ટકાવારી — તમારી ભાષામાં.',
      'crumbs.home': 'હોમ',
      'hero.badge': 'મફત · લોગિન વિના · ખાનગી',
      'hero.title': 'GTU CGPA, CPI અને SPI કેલ્કુલેટર',
      'hero.lead': 'GTUના સત્તાવાર સૂત્રથી તમારા CGPA, CPI કે SPIને ટકાવારીમાં ફેરવો, અથવા ગ્રેડ અને ક્રેડિટમાંથી સેમિસ્ટર SPI અને સંચિત સ્કોર કાઢો. બધું તમારા બ્રાઉઝરમાં ચલે છે — કોઈ સાઈન-અપ, અપલોડ કે ડેટા સંગ્રહ નહીં.',
      'hero.formula': 'સત્તાવાર સૂત્ર',
      'hero.formulaValue': 'ટકાવારી = (CPI/CGPA − 0.5) × 10',
      'hero.bands': 'વર્ગ શ્રેણીઓ',
      'hero.bandsValue': 'પાસ · બીજો વર્ગ · પ્રથમ વર્ગ · વિશિષ્ટતા સાથે પ્રથમ',
      'hero.private': 'ફક્ત બ્રાઉઝરમાં',
      'hero.privateValue': 'તમારા ગુણ તમારા ઉપકરણ પર રહે છે',
      'lang.label': 'ભાષા',
      'tabs.convert': 'CGPA ↔ ટકાવારી',
      'tabs.index': 'SPI અને CPI',
      'convert.heading': 'CGPA / CPI / SPI થી ટકાવારી',
      'convert.lead': 'GTU ત્રણેય સ્કોર માટે એક જ સૂત્ર વાપરે છે: 0.5 ઘટાડો, પછી 10થી ગુણાકાર કરો. જ્યારે ફોર્મ સ્કોર માંગે અને તમારી પાસે ફક્ત ટકાવારી હોય, ત્યારે ઊલટી દિશા પસંદ કરો.',
      'convert.dir.toPercent': 'સ્કોર → ટકાવારી',
      'convert.dir.toScore': 'ટકાવારી → સ્કોર',
      'convert.label.score': 'CPI / CGPA / SPI (0–10)',
      'convert.label.percent': 'ટકાવારી (0–100)',
      'convert.hint.score': 'તમારા GTU માર્કશીટ પર છપાયેલો આંકદો દાખલ કરો.',
      'convert.hint.percent': 'એ ટકાવારી દાખલ કરો જેને તમે સ્કોરમાં ફેરવવા માંગો છો.',
      'convert.calculate': 'ગણતરી કરો',
      'convert.reset': 'રીસેટ',
      'convert.example': '8.0 અજમાવો',
      'convert.resultTitle': 'તમારું પરિણામ',
      'common.copy': 'પરિણામ કોપી કરો',
      'copy.ok': 'કોપી થયું',
      'copy.fail': 'કોપી ન થઈ શક્યું',
      'index.heading': 'SPI / CPI કેલ્કુલેટર',
      'index.lead': 'SPI એ એક સેમિસ્ટરના ગ્રેડનું ક્રેડિટ-ભારિત સરેરાશ છે. CPI બધા પૂર્ણ સેমિસ્ટરનું સરેરાશ છે; ડિગ્રી CGPA માટે GTU છેલ્લા ચાર સેમિસ્ટર લે છે.',
      'index.mode.subjects': 'વિષય અને ગ્રેડથી',
      'index.mode.semesters': 'સેમિસ્ટર SPIથી',
      'index.subjectNote': 'દરેક વિષયના ક્રેડિટ અને ગ્રેડ દાખલ કરો. નામ ઐચ્છિક છે.',
      'index.semesterNote': 'દરેક સેમિસ્ટરની SPI અને કુલ ક્રેડિટ દાખલ કરો.',
      'index.addSubject': 'વિષય ઉમેરો',
      'index.addSemester': 'સેમિસ્ટર ઉમેરો',
      'index.loadExample': 'ઉદાહરણ ભરો',
      'index.lastFour': 'છેલ્લા 4 સેમિસ્ટર (CGPA) વાપરો',
      'index.resultTitle': 'તમારું પરિણામ',
      'index.nameHeader': 'વિષય',
      'index.creditsHeader': 'ક્રેડિટ',
      'index.gradeHeader': 'ગ્રેડ',
      'index.semHeader': 'સેમિસ્ટર',
      'index.spiHeader': 'SPI',
      'index.namePlaceholder': 'વિષય (ઐચ્છિક)',
      'index.semPlaceholder': 'સેમ 1',
      'index.remove': 'પંક્તિ દૂર કરો',
      'index.detailSubjects': 'SPI એ આ સેમિસ્ટરના ગ્રેડનું ક્રેડિટ-ભારિત સરેરાશ છે.',
      'index.detailSemestersAll': 'CPI એ દાખલ કરેલા બધા સેમિસ્ટરનું ક્રેડિટ-ભારિત સરેરાશ છે.',
      'index.detailSemestersLast4': 'CGPA છેલ્લા ચાર સેમિસ્ટર પર આધારિત છે, જેમ GTU ડિગ્રી વર્ગીકરણમાં કરે છે.',
      'grades.heading': 'GTU 10-અંક ગ્રેડ સ્કેલ',
      'grades.lead': 'કેલ્કુલેટરમાં સામાન્ય CBCS ગ્રેડ અંક વપરાય છે. તમારી યોજનાના નિયમો જરૂર તપાસો કારણ કે પાસ બેન્ડ અને ગ્રેડના નામ કાર્યક્રમ અને પ્રવેશ વર્ષ મુજબ અલગ હોઈ શકે છે.',
      'grades.grade': 'ગ્રેડ',
      'grades.points': 'ગ్రેડ અંક',
      'grades.rough': 'અંદાજિત ગુણ',
      'grades.o': 'ઉત્કૃષ્ટ · 90%+',
      'grades.aplus': 'શાનદાર · 80–89%',
      'grades.a': 'સારું · 70–79%',
      'grades.bplus': 'સરેરાશથી ઉપર · 60–69%',
      'grades.b': 'સરેરાશ · 50–59%',
      'grades.c': 'પાસ · 45–49%',
      'grades.d': 'પાસ · 40–44%',
      'grades.f': 'ફેલ',
      'grades.note': 'ગ્રેડ સ્કેલ SPI અને CPIમાં જાય છે. ટકાવારીમાં ફેરવવું અલગ છે અને હંમેશા (સ્કોર − 0.5) × 10થી થાય છે, સ્કોર × 10 કે × 9.5થી નહીં.',
      'guide.formula.heading': 'GTU CGPA થી ટકાવારી: સૂત્ર અને ઉદાહરણો',
      'guide.formula.p1': 'GTU સૂચના ક્ર. 1/2012 મુજબ ટકાવારી ગુણ = (CPI અથવા CGPA − 0.5) × 10 છે. આ જ નિયમ SPI, CPI અને CGPAને લાગુ પડે છે, એટલે CGPA 8.0 એટલે 75%, 80% કે 76% નહીં. પ્લેસમેન્ટ, શિષ્યવૃત્તિ અને ઉચ્ચ અભ્યાસના મોટાભાગના ફોર્મ આ જ ટકાવારી માંગે છે.',
      'guide.formula.p2': 'જ્યારે ફોર્મ 10-અંક સ્કોર માંગે, ત્યારે ઊલટું સૂત્ર વાપરો: ટકાવારી ÷ 10 + 0.5. ઉદાહરણ તરીકે 75% એટલે 8.0. 0.5થી ઓછા સ્કોરે કાચા સૂત્રથી ઋણાત્મક માન આવે છે; આ પૃષ્ઠ અહીં 0% બતાવે છે અને પરિણામમાં નોંધ ઉમેરે છે.',
      'guide.table.intro': 'ઝડપી સંદર્ભ: CGPA/CPI થી ટકાવારી',
      'guide.table.score': 'CGPA / CPI',
      'guide.table.percent': 'ટકાવારી',
      'guide.table.class': 'સમતુલ્ય વર્ગ',
      'guide.index.heading': 'GTU SPI અને CPI કેલ્કુલેટર: સ્કોર કેવી રીતે કાઢવાય',
      'guide.index.p1': 'SPI એ એક સેમિસ્ટરનું ક્રેડિટ-ભારિત સરેરાશ છે: દરેક ગ્રેડ અંકને તેના ક્રેડિટથી ગુણાકાર કરો, સરવાળો કરો અને કુલ ક્રેડિટથી ભાગો. CPI આ ગણતરી બધા પૂર્ણ સેમિસ્ટર પર કરે છે. ડિગ્રી વર્ગીકરણ માટે GTU છેલ્લા ચાર સેમિસ્ટરનો CGPA લે છે.',
      'guide.index.p2': 'જ્યારે તમને ગ્રેડ અને ક્રેડિટ ખબર હોય, ત્યારે ઉપરનો વિષય મોડ પસંદ કરો. જ્યારે માર્કશીટમાં દરેક સેમિસ્ટરની SPI પહેલેથી હોય, ત્યારે સેમિસ્ટર મોડ પસંદ કરો. “છેલ્લા 4 સેમિસ્ટર વાપરો” ફક્ત ત્યારે જ ચુંટો જ્યારે ફોર્મ CGPA માંગતું હોય, CPI નહીં.',
      'guide.use.heading': 'આ GTU કેલ્કુલેટરનો સુરક્ષિત ઉપયોગ',
      'guide.use.p1': 'ગુણ તમારી GTU માર્કશીટ પર છપાયા મુજબ દાખલ કરો, જરૂરી દિશા પસંદ કરો અને ગણતરીની લાઈન સાથે પરિણામ કોપી કરો. જો પ્રાપ્તકર્તા પૂછે કે ટકાવારી કેવી રીતે કાઢી, તો સૂચના ક્રમાંક પાસે રાખો.',
      'guide.use.p2': 'આ ટૂલ ઝડપી અંદાજ અને ફોર્મ ભરવા માટે છે. નોકરી, સરકારી અરજી કે વિદેશ પ્રવેશ માટે અંતિમ ટકાવારી તમારી માર્કશીટથી ચકાસો અથવા કૉલેજ પરીક્ષા વિભાગ પાસેથી સત્તાવાર રૂપાંતર પ્રમાણપત્ર માંગો.',
      'keywords.heading': 'આ પૃષ્ઠ આ GTU કેલ્કુલેટર શોધશબ્દોને આવરી લે છે',
      'keywords.lead': 'પ્લેસમેન્ટ, શિષ્યવૃત્તિ અને ઉચ્ચ અભ્યાસના ફોર્મ ભરતા પહેલા વિદ્યાર્થીઓ આ શબ્દો શોધે છે. અહીંના ટૂલ અને માર્ગદર્શિકાઓ આ બધું આવરી લે છે.',
      'faq.heading': 'વારંવાર પૂછાતા પ્રશ્નો',
      'faq.q1': 'GTU CGPAને ટકાવારીમાં ફેરવવાનો સત્તાવાર સૂત્ર શું છે?',
      'faq.a1': 'GTU સૂચના ક્ર. 1/2012 મુજબ <strong>ટકાવારી ગુણ = (CPI અથવા CGPA − 0.5) × 10</strong>. આ જ નિયમ SPI, CPI અને CGPAને લાગુ પડે છે.',
      'faq.q2': 'શું GTU માટે CGPA × 10 કે × 9.5 સાચું છે?',
      'faq.a2': 'બંને નહીં. સામાન્ય 9.5 ગુણાકાર અન્ય પ્રણાલીઓનો છે. GTUનો પોતાનો સૂચિત સૂત્ર છે: પહેલા 0.5 ઘટાડો, પછી 10થી ગુણાકાર કરો. CGPA 8.0 એટલે 80% નહીં, 75% થાય.',
      'faq.q3': 'SPI, CPI અને CGPA વચ્ચે શું તફાવત છે?',
      'faq.a3': '<strong>SPI</strong> એ એક સેમિસ્ટર છે. <strong>CPI</strong> એ બધા પૂર્ણ સેમિસ્ટરનું ક્રેડિટ-ભારિત સરેરાશ છે. બે વર્ષથી લાંબા અભ્યાસક્રમોમાં <strong>CGPA</strong> છેલ્લા ચાર સેમિસ્ટર પર આધારિત છે.',
      'faq.q4': 'શું હું આ પરિણામ સત્તાવાર GTU પ્રમાણપત્રની જગ્યાએ વાપરી શકું?',
      'faq.a4': 'ના. આ ફોર્મ અને આયોજન માટે ઝડપી અંદાજ છે. નોકરી, સરકારી અરજી કે વિદેશ પ્રવેશ માટે તમારા માર્કશીટની ટકાવારી વાપરો અથવា GTU/કૉલેજ પરીક્ષા વિભાગ પાસેથી સત્તાવાર રૂપાંતર પ્રમાણપત્ર માંગો.',
      'faq.q5': 'શું હું આ પૃષ્ઠ હિંદી કે ગુજરાતીમાં વાપરી શકું?',
      'faq.a5': 'હા. ઉપરના ભાષા બટન વાપરો. બધા લેબલ, સૂચનાઓ અને જવાબ અંગ્રેજી, હિંદી અને ગુજરાતીમાં બદલાય છે, અને તમારી પસંદગી આ ઉપકરણ પર યાદ રહે છે.',
      'faq.q6': 'GTU માં CGPA 8.0 એટલે કેટલી ટકાવારી?',
      'faq.a6': 'GTUના સત્તાવાર સૂત્રથી CGPA 8.0 = (8.0 − 0.5) × 10 = 75% થાય. તેને 80% કે 76% લખવું જોઈએ નહીં.',
      'faq.q7': 'GTU SPI ને ગ્રેડ અને ક્રેડિટથી કેવી રીતે કાઢવી?',
      'faq.a7': 'દરેક વિષયના ગ્રેડ અંકને ક્રેડિટથી ગુણાકાર કરો, બધા ગુણાકારનો સરવાળો કરો અને કુલ ક્રેડિટથી ભાગો. આ SPI છે; આ જ રીત બધા સેમિસ્ટર પર લાગુ કરવાથી CPI મળે છે.',
      'related.heading': 'Khudkibook પર વધુ વાંચો',
      'related.cgpa': 'CGPA થી ટકાવારી માર્ગદર્શિકા — સૂત્ર, કોષ્ટક અને પ્રમાણપત્રના પગલાં',
      'related.spi': 'SPI અને CPI માર્ગદર્શિકા — સંપૂર્ણ ઉદાહરણ સાથે',
      'related.improve': 'તમારી GTU CPI કેવી રીતે સુધારવી',
      'related.notice': 'સત્તાવાર GTU સૂચના 1/2012 (PDF)',
      'disclaimer': 'આ કેલ્કુલેટર અંદાજ છે, સત્તાવાર GTU રેકોર્ડ નહીં. ગ્રેડ બેન્ડ અને ક્રેડિટ નિયમ યોજના અને પ્રવેશ વર્ષ મુજબ બદલાઈ શકે છે. એમ્પ્લોયર કે યુનિવર્સિટીને મોકલતા પહેલા અંતિમ આંકદો તમારા માર્કશીટ કે સત્તાવાર પરિપત્ર સાથે ચકાસો.',
      'errors.score': 'કૃપા કરી 0 અને 10 વચ્ચે માન્ય સ્કોર દાખલ કરો.',
      'errors.percent': 'કૃપા કરી 0 અને 100 વચ્ચે માન્ય ટકાવારી દાખલ કરો.',
      'errors.credits': 'ક્રેડિટ તપાસો: 0 કરતાં મોટી સંખ્યા દાખલ કરો.',
      'errors.spi': 'SPI તપાસો: દરેક માન 0 અને 10 વચ્ચે હોવું જોઈએ.',
      'errors.rows': 'ઓછામાં ઓછી એક પંક્તિમાં માન્ય ક્રેડિટ દાખલ કરો.',
      'class.distinction': 'વિશિષ્ટતા સાથે પ્રથમ વર્ગ',
      'class.first': 'પ્રથમ વર્ગ',
      'class.second': 'બીજો વર્ગ',
      'class.pass': 'પાસ વર્ગ',
      'result.percent': 'સમતુલ્ય ટકાવારી',
      'result.class': 'સમતુલ્ય વર્ગ',
      'result.totalCredits': 'કુલ ક્રેડિટ',
      'result.spi': 'SPI (આ સેમિસ્ટર)',
      'result.cpi': 'CPI (બધા સેમિસ્ટર)',
      'result.cgpa': 'CGPA (છેલ્લા ચાર સેમિસ્ટર)',
      'result.workingPercent': 'ગણતરી: ({score} − 0.5) × 10 = {percent}%',
      'result.workingScore': 'ગણતરી: ({percent} ÷ 10) + 0.5 = {score}',
      'result.workingSpi': 'ગણતરી: Σ(ગ્રેડ અંક × ક્રેડિટ) ÷ Σક્રેડિટ = {weighted} ÷ {credits}',
      'result.workingCpi': 'ગણતરી: Σ(SPI × ક્રેડિટ) ÷ Σક્રેડિટ = {weighted} ÷ {credits}',
      'result.extraSemesters': 'તમે {n} સેમિસ્ટર દાખલ કર્યા; CGPA છેલ્લા 4 વાપરે છે.',
      'result.clamped': '0.5થી ઓછા સ્કોરે GTUના સૂત્રથી ઋણાત્મક માન આવે છે; અહીં 0% બતાવ્યું છે.'
    }
  };

  const DEFAULT_SUBJECTS = () => [
    { name: '', credits: '4', grade: 'A' },
    { name: '', credits: '4', grade: 'A' },
    { name: '', credits: '3', grade: 'B+' },
    { name: '', credits: '3', grade: 'O' },
    { name: '', credits: '2', grade: 'A' }
  ];

  const DEFAULT_SEMESTERS = () => [
    { label: 'Sem 1', credits: '20', spi: '' },
    { label: 'Sem 2', credits: '21', spi: '' },
    { label: 'Sem 3', credits: '18', spi: '' },
    { label: 'Sem 4', credits: '21', spi: '' }
  ];

  const state = {
    lang: 'en',
    tool: 'convert',
    dir: 'to-percent',
    indexMode: 'subjects',
    subjects: DEFAULT_SUBJECTS(),
    semesters: DEFAULT_SEMESTERS(),
    lastFour: false,
    convertOutcome: null,
    indexOutcome: null
  };

  function percentageFromScore(score) {
    return (score - 0.5) * 10;
  }

  function displayPercent(score) {
    return Math.max(0, percentageFromScore(score));
  }

  function scoreFromPercentage(percent) {
    return percent / 10 + 0.5;
  }

  function classForScore(score) {
    if (score >= 7.1) return 'distinction';
    if (score >= 6.5) return 'first';
    if (score >= 5.5) return 'second';
    return 'pass';
  }

  function round(value, places) {
    const factor = Math.pow(10, places);
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  function fmt(value) {
    return Number(value).toFixed(2);
  }

  function t(key, vars) {
    const value = (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
    if (!vars) return value;
    return value.replace(/\{(\w+)\}/g, (match, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match));
  }

  function byId(id) {
    return typeof document === 'undefined' ? null : document.getElementById(id);
  }

  function showError(id, message) {
    const node = byId(id);
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
  }

  function clearError(id) {
    const node = byId(id);
    if (node) {
      node.textContent = '';
      node.hidden = true;
    }
  }

  function copyText(text, button) {
    const label = button && button.querySelector('span');
    const fallback = () => {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      return ok;
    };
    const done = ok => {
      if (!label) return;
      label.textContent = t(ok ? 'copy.ok' : 'copy.fail');
      window.setTimeout(() => { label.textContent = t('common.copy'); }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => done(true), () => done(fallback()));
    } else {
      done(fallback());
    }
  }

  function updateConvertLabels() {
    const toPercent = state.dir === 'to-percent';
    const label = byId('scoreLabel');
    const hint = byId('scoreHint');
    const input = byId('scoreInput');
    if (label) label.textContent = t(toPercent ? 'convert.label.score' : 'convert.label.percent');
    if (hint) hint.textContent = t(toPercent ? 'convert.hint.score' : 'convert.hint.percent');
    if (input) {
      input.min = '0';
      input.max = toPercent ? '10' : '100';
      input.placeholder = toPercent ? '8.00' : '75.00';
    }
    document.querySelectorAll('[data-dir]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.dir === state.dir));
    });
  }

  function renderConvertResult() {
    const box = byId('convertResult');
    const value = byId('convertValue');
    const meta = byId('convertMeta');
    const working = byId('convertWorking');
    if (!box || !state.convertOutcome) {
      if (box) box.hidden = true;
      return;
    }
    const outcome = state.convertOutcome;
    const className = t('class.' + outcome.classKey);
    if (outcome.type === 'percent') {
      value.textContent = fmt(outcome.percent) + '%';
      meta.textContent = t('result.class') + ': ' + className;
      const workingPercent = outcome.clamped ? fmt(percentageFromScore(outcome.score)) : fmt(outcome.percent);
      working.textContent = t('result.workingPercent', { score: fmt(outcome.score), percent: workingPercent }) + (outcome.clamped ? ' ' + t('result.clamped') : '');
    } else {
      value.textContent = fmt(outcome.score) + ' / 10';
      meta.textContent = t('result.percent') + ': ' + fmt(outcome.percent) + '% · ' + t('result.class') + ': ' + className;
      working.textContent = t('result.workingScore', { percent: fmt(outcome.percent), score: fmt(outcome.score) });
    }
    box.hidden = false;
  }

  function renderConvert(options) {
    const silent = Boolean(options && options.silentErrors);
    clearError('convertError');
    const raw = byId('scoreInput') ? byId('scoreInput').value.trim() : '';
    const number = Number(raw);
    if (state.dir === 'to-percent') {
      if (raw === '' || !Number.isFinite(number) || number < 0 || number > 10) {
        state.convertOutcome = null;
        if (!silent) showError('convertError', t('errors.score'));
        renderConvertResult();
        return;
      }
      state.convertOutcome = {
        type: 'percent',
        score: round(number, 4),
        percent: round(displayPercent(number), 2),
        clamped: number < 0.5,
        classKey: classForScore(number)
      };
    } else {
      if (raw === '' || !Number.isFinite(number) || number < 0 || number > 100) {
        state.convertOutcome = null;
        if (!silent) showError('convertError', t('errors.percent'));
        renderConvertResult();
        return;
      }
      const score = round(scoreFromPercentage(number), 4);
      state.convertOutcome = {
        type: 'score',
        percent: round(number, 2),
        score: score,
        classKey: classForScore(score)
      };
    }
    renderConvertResult();
  }

  function gradePoints(code) {
    const grade = GRADES.find(item => item.code === code);
    return grade ? grade.points : 0;
  }

  function renderSubjectRows() {
    const host = byId('subjectRows');
    if (!host) return;
    host.innerHTML = state.subjects.map((row, index) => `
      <div class="calc-row">
        <div><label>${t('index.nameHeader')}</label><input type="text" data-subject-index="${index}" data-field="name" value="${escapeAttribute(row.name)}" placeholder="${escapeAttribute(t('index.namePlaceholder'))}" /></div>
        <div><label>${t('index.creditsHeader')}</label><input type="number" min="0.5" max="30" step="0.5" inputmode="decimal" data-subject-index="${index}" data-field="credits" value="${escapeAttribute(row.credits)}" /></div>
        <div><label>${t('index.gradeHeader')}</label><select data-subject-index="${index}" data-field="grade">${GRADES.map(grade => `<option value="${grade.code}"${grade.code === row.grade ? ' selected' : ''}>${grade.code} · ${grade.points}</option>`).join('')}</select></div>
        <button type="button" class="calc-icon-btn" data-remove-subject="${index}" aria-label="${escapeAttribute(t('index.remove'))}" title="${escapeAttribute(t('index.remove'))}"><i class="fas fa-trash-can"></i></button>
      </div>
    `).join('');
  }

  function renderSemesterRows() {
    const host = byId('semesterRows');
    if (!host) return;
    host.innerHTML = state.semesters.map((row, index) => `
      <div class="calc-row sem">
        <div><label>${t('index.semHeader')}</label><input type="text" data-semester-index="${index}" data-field="label" value="${escapeAttribute(row.label)}" placeholder="${escapeAttribute(t('index.semPlaceholder'))}" /></div>
        <div><label>${t('index.creditsHeader')}</label><input type="number" min="0.5" max="40" step="0.5" inputmode="decimal" data-semester-index="${index}" data-field="credits" value="${escapeAttribute(row.credits)}" /></div>
        <div><label>${t('index.spiHeader')}</label><input type="number" min="0" max="10" step="0.01" inputmode="decimal" data-semester-index="${index}" data-field="spi" value="${escapeAttribute(row.spi)}" /></div>
        <button type="button" class="calc-icon-btn" data-remove-semester="${index}" aria-label="${escapeAttribute(t('index.remove'))}" title="${escapeAttribute(t('index.remove'))}"><i class="fas fa-trash-can"></i></button>
      </div>
    `).join('');
  }

  function escapeAttribute(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderIndexResult() {
    const box = byId('indexResult');
    const value = byId('indexValue');
    const meta = byId('indexMeta');
    const detail = byId('indexDetail');
    const working = byId('indexWorking');
    if (!box || !state.indexOutcome) {
      if (box) box.hidden = true;
      return;
    }
    const outcome = state.indexOutcome;
    value.textContent = fmt(outcome.value);
    meta.textContent = outcome.label + ': ' + fmt(outcome.percent) + '% · ' + t('result.class') + ': ' + t('class.' + outcome.classKey) + ' · ' + t('result.totalCredits') + ': ' + fmt(outcome.totalCredits);
    detail.textContent = outcome.detail + (outcome.extra || '') + (outcome.clamped ? ' ' + t('result.clamped') : '');
    if (working) working.textContent = t(outcome.workingKey, outcome.workingVars);
    box.hidden = false;
  }

  function calculateIndex(options) {
    const silent = Boolean(options && options.silentErrors);
    clearError('indexError');
    const fail = message => {
      state.indexOutcome = null;
      if (!silent) showError('indexError', message);
      renderIndexResult();
    };
    let result;
    if (state.indexMode === 'subjects') {
      let weighted = 0;
      let credits = 0;
      for (const row of state.subjects) {
        const value = Number(row.credits);
        if (String(row.credits).trim() === '' || !Number.isFinite(value) || value <= 0 || value > 30) {
          fail(t('errors.credits'));
          return;
        }
        credits += value;
        weighted += value * gradePoints(row.grade);
      }
      if (!credits) {
        fail(t('errors.rows'));
        return;
      }
      const spi = weighted / credits;
      result = {
        mode: 'subjects',
        label: t('result.spi'),
        value: round(spi, 4),
        percent: round(displayPercent(spi), 2),
        clamped: spi < 0.5,
        classKey: classForScore(spi),
        totalCredits: round(credits, 2),
        detail: t('index.detailSubjects'),
        extra: '',
        workingKey: 'result.workingSpi',
        workingVars: { weighted: round(weighted, 2), credits: round(credits, 2) }
      };
    } else {
      const rows = state.lastFour ? state.semesters.slice(-4) : state.semesters;
      let weighted = 0;
      let credits = 0;
      for (const row of rows) {
        const creditValue = Number(row.credits);
        const spiValue = Number(row.spi);
        if (String(row.credits).trim() === '' || !Number.isFinite(creditValue) || creditValue <= 0 || creditValue > 40) {
          fail(t('errors.credits'));
          return;
        }
        if (String(row.spi).trim() === '' || !Number.isFinite(spiValue) || spiValue < 0 || spiValue > 10) {
          fail(t('errors.spi'));
          return;
        }
        credits += creditValue;
        weighted += creditValue * spiValue;
      }
      if (!credits) {
        fail(t('errors.rows'));
        return;
      }
      const score = weighted / credits;
      result = {
        mode: 'semesters',
        label: state.lastFour ? t('result.cgpa') : t('result.cpi'),
        value: round(score, 4),
        percent: round(displayPercent(score), 2),
        clamped: score < 0.5,
        classKey: classForScore(score),
        totalCredits: round(credits, 2),
        detail: state.lastFour ? t('index.detailSemestersLast4') : t('index.detailSemestersAll'),
        extra: state.lastFour && state.semesters.length > 4 ? ' ' + t('result.extraSemesters', { n: state.semesters.length }) : '',
        workingKey: 'result.workingCpi',
        workingVars: { weighted: round(weighted, 2), credits: round(credits, 2) }
      };
    }
    state.indexOutcome = result;
    renderIndexResult();
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('[data-tool-tab]').forEach(button => {
      const selected = button.dataset.toolTab === tool;
      button.setAttribute('aria-selected', String(selected));
      const panel = byId('panel-' + button.dataset.toolTab);
      if (panel) panel.hidden = !selected;
    });
  }

  function setIndexMode(mode) {
    state.indexMode = mode;
    document.querySelectorAll('[data-index-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.indexMode === mode));
    });
    const subjects = byId('indexSubjects');
    const semesters = byId('indexSemesters');
    if (subjects) subjects.hidden = mode !== 'subjects';
    if (semesters) semesters.hidden = mode !== 'semesters';
    state.indexOutcome = null;
    renderIndexResult();
    clearError('indexError');
  }

  function setLanguage(lang) {
    if (!I18N[lang]) lang = 'en';
    state.lang = lang;
    try { window.localStorage.setItem('kb-calculator-lang', lang); } catch (e) { state.storageFailed = true; }
    applyLanguage();
  }

  function applyLanguage() {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = state.lang;
    document.title = t('page.title') + ' | Khudkibook';
    document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach(node => { node.innerHTML = t(node.dataset.i18nHtml); });
    document.querySelectorAll('[data-lang-btn]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.langBtn === state.lang));
    });
    const langGroup = document.querySelector('.calc-lang');
    if (langGroup) langGroup.setAttribute('aria-label', t('lang.label'));
    updateConvertLabels();
    renderSubjectRows();
    renderSemesterRows();
    renderConvertResult();
    renderIndexResult();
    if (state.indexOutcome) {
      const mode = state.indexOutcome.mode;
      state.indexOutcome.label = mode === 'subjects'
        ? t('result.spi')
        : (state.lastFour ? t('result.cgpa') : t('result.cpi'));
      state.indexOutcome.detail = mode === 'subjects'
        ? t('index.detailSubjects')
        : (state.lastFour ? t('index.detailSemestersLast4') : t('index.detailSemestersAll'));
      state.indexOutcome.extra = mode === 'semesters' && state.lastFour && state.semesters.length > 4
        ? ' ' + t('result.extraSemesters', { n: state.semesters.length })
        : '';
      state.indexOutcome.classKey = classForScore(state.indexOutcome.value);
      state.indexOutcome.workingKey = mode === 'subjects' ? 'result.workingSpi' : 'result.workingCpi';
      renderIndexResult();
    }
  }

  function resetConvert() {
    state.convertOutcome = null;
    const input = byId('scoreInput');
    if (input) input.value = '';
    clearError('convertError');
    renderConvertResult();
  }

  function resetIndex() {
    state.indexOutcome = null;
    state.subjects = DEFAULT_SUBJECTS();
    state.semesters = DEFAULT_SEMESTERS();
    state.lastFour = false;
    const check = byId('lastFour');
    if (check) check.checked = false;
    clearError('indexError');
    renderSubjectRows();
    renderSemesterRows();
    renderIndexResult();
  }

  function bindEvents() {
    document.querySelectorAll('[data-lang-btn]').forEach(button => {
      button.addEventListener('click', () => setLanguage(button.dataset.langBtn));
    });

    document.querySelectorAll('[data-tool-tab]').forEach(button => {
      button.addEventListener('click', () => setTool(button.dataset.toolTab));
    });

    document.querySelectorAll('[data-dir]').forEach(button => {
      button.addEventListener('click', () => {
        state.dir = button.dataset.dir;
        state.convertOutcome = null;
        resetConvert();
        updateConvertLabels();
      });
    });

    document.querySelectorAll('[data-index-mode]').forEach(button => {
      button.addEventListener('click', () => setIndexMode(button.dataset.indexMode));
    });

    const scoreInput = byId('scoreInput');
    if (scoreInput) {
      scoreInput.addEventListener('input', () => renderConvert({ silentErrors: true }));
      scoreInput.addEventListener('keydown', event => { if (event.key === 'Enter') renderConvert(); });
    }
    const convertRun = byId('convertRun');
    if (convertRun) convertRun.addEventListener('click', renderConvert);
    const convertReset = byId('convertReset');
    if (convertReset) convertReset.addEventListener('click', resetConvert);
    const convertCopy = byId('convertCopy');
    if (convertCopy) convertCopy.addEventListener('click', () => {
      const outcome = state.convertOutcome;
      if (!outcome) return;
      const text = outcome.type === 'percent'
        ? t('convert.label.score') + ': ' + fmt(outcome.score) + '\n' + t('result.percent') + ': ' + fmt(outcome.percent) + '%\n' + t('result.class') + ': ' + t('class.' + outcome.classKey)
        : t('convert.label.percent') + ': ' + fmt(outcome.percent) + '%\n' + t('convert.label.score') + ': ' + fmt(outcome.score) + '\n' + t('result.class') + ': ' + t('class.' + outcome.classKey);
      copyText(text, convertCopy);
    });

    document.querySelectorAll('[data-convert-example]').forEach(button => {
      button.addEventListener('click', () => {
        state.dir = 'to-percent';
        updateConvertLabels();
        const input = byId('scoreInput');
        if (input) input.value = button.dataset.convertExample;
        renderConvert();
      });
    });

    const subjectHost = byId('subjectRows');
    if (subjectHost) {
      subjectHost.addEventListener('input', event => {
        const index = event.target.dataset.subjectIndex;
        const field = event.target.dataset.field;
        if (index === undefined || !field) return;
        state.subjects[Number(index)][field] = event.target.value;
        calculateIndex({ silentErrors: true });
      });
      subjectHost.addEventListener('change', event => {
        const index = event.target.dataset.subjectIndex;
        const field = event.target.dataset.field;
        if (index === undefined || !field) return;
        state.subjects[Number(index)][field] = event.target.value;
        calculateIndex({ silentErrors: true });
      });
      subjectHost.addEventListener('click', event => {
        const button = event.target.closest('[data-remove-subject]');
        if (!button) return;
        state.subjects.splice(Number(button.dataset.removeSubject), 1);
        if (!state.subjects.length) state.subjects.push({ name: '', credits: '4', grade: 'A' });
        renderSubjectRows();
        calculateIndex({ silentErrors: true });
      });
    }

    const semesterHost = byId('semesterRows');
    if (semesterHost) {
      semesterHost.addEventListener('input', event => {
        const index = event.target.dataset.semesterIndex;
        const field = event.target.dataset.field;
        if (index === undefined || !field) return;
        state.semesters[Number(index)][field] = event.target.value;
        calculateIndex({ silentErrors: true });
      });
      semesterHost.addEventListener('click', event => {
        const button = event.target.closest('[data-remove-semester]');
        if (!button) return;
        state.semesters.splice(Number(button.dataset.removeSemester), 1);
        if (!state.semesters.length) state.semesters.push({ label: 'Sem 1', credits: '20', spi: '' });
        renderSemesterRows();
        calculateIndex({ silentErrors: true });
      });
    }

    const addSubject = byId('addSubject');
    if (addSubject) addSubject.addEventListener('click', () => {
      state.subjects.push({ name: '', credits: '4', grade: 'A' });
      renderSubjectRows();
      calculateIndex({ silentErrors: true });
    });

    const addSemester = byId('addSemester');
    if (addSemester) addSemester.addEventListener('click', () => {
      state.semesters.push({ label: 'Sem ' + (state.semesters.length + 1), credits: '20', spi: '' });
      renderSemesterRows();
      calculateIndex({ silentErrors: true });
    });

    const lastFour = byId('lastFour');
    if (lastFour) lastFour.addEventListener('change', () => {
      state.lastFour = lastFour.checked;
      if (state.indexMode === 'semesters') calculateIndex({ silentErrors: true });
    });

    document.querySelectorAll('[data-index-example]').forEach(button => {
      button.addEventListener('click', () => {
        if (button.dataset.indexExample === 'subjects') {
          state.indexMode = 'subjects';
          state.subjects = [
            { name: 'Mathematics', credits: '5', grade: 'A+' },
            { name: 'Physics', credits: '4', grade: 'A' },
            { name: 'Programming', credits: '4', grade: 'O' },
            { name: 'Communication Skills', credits: '3', grade: 'B+' },
            { name: 'Workshop', credits: '2', grade: 'A' }
          ];
          renderSubjectRows();
        } else {
          state.indexMode = 'semesters';
          state.semesters = [
            { label: 'Sem 1', credits: '20', spi: '8.20' },
            { label: 'Sem 2', credits: '21', spi: '7.80' },
            { label: 'Sem 3', credits: '18', spi: '8.72' },
            { label: 'Sem 4', credits: '21', spi: '7.60' }
          ];
          renderSemesterRows();
        }
        setIndexMode(state.indexMode);
        calculateIndex();
      });
    });

    const indexRun = byId('indexRun');
    if (indexRun) indexRun.addEventListener('click', calculateIndex);
    const indexReset = byId('indexReset');
    if (indexReset) indexReset.addEventListener('click', resetIndex);
    const indexCopy = byId('indexCopy');
    if (indexCopy) indexCopy.addEventListener('click', () => {
      const outcome = state.indexOutcome;
      if (!outcome) return;
      const text = outcome.label + ': ' + fmt(outcome.value) + '\n' + t('result.percent') + ': ' + fmt(outcome.percent) + '%\n' + t('result.class') + ': ' + t('class.' + outcome.classKey) + '\n' + t('result.totalCredits') + ': ' + fmt(outcome.totalCredits);
      copyText(text, indexCopy);
    });
  }

  function initialLanguage() {
    let saved = '';
    try { saved = window.localStorage.getItem('kb-calculator-lang') || ''; } catch (e) { saved = ''; }
    if (I18N[saved]) return saved;
    const browser = (window.navigator.language || '').toLowerCase();
    if (browser.indexOf('gu') === 0) return 'gu';
    if (browser.indexOf('hi') === 0) return 'hi';
    return 'en';
  }

  function init() {
    state.lang = initialLanguage();
    applyLanguage();
    setTool('convert');
    setIndexMode('subjects');
    bindEvents();
  }

  const api = { percentageFromScore, scoreFromPercentage, classForScore, GRADES, I18N };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.GTUCalculator = api;
  if (typeof document !== 'undefined' && document.getElementById('gtuCalcRoot')) init();
})();
