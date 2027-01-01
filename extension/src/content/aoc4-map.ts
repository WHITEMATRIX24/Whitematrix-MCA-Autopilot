/**
 * AOC-4 inventory id (backend/app/pipeline/aoc_inventory.json) -> control name on MCA's online form, read on 2027-01-01.
 * "name#1" is the second row of a repeating table. Ids that are missing are entered by hand, on purpose:
 * - 37, 107, 360: the form asks for these per row or as an attachment
 * - 141-147: the form splits receivables by age, we hold one figure
 * - 402-412: attachments, declaration and DSC
 * - 413-564: not on this form
 */
const map: Record<number, string> = {
  2: "authorizedCapitalOfCompany", 3: "numberOfMembers", 4: "nameOfCompany", 5: "addressOfRegisterCompany",
  6: "emailIDofCompany", 7: "fromDate", 8: "toDate", 9: "textbox1643785189026", 10: "natureS",
  11: "wetherProFinancialStatement", 12: "whetherAdoptedAdjAGM",
  13: "DINorIncome#0", 14: "name#0", 15: "designation#0", 16: "DateOfSigning#0",
  17: "DINorIncome#1", 18: "name#1", 19: "designation#1", 20: "DateOfSigning#1",
  21: "DateOfBoard",
  22: "din#0", 23: "name1#0", 24: "designation1#0", 25: "DateOfSigningOfBoard#0",
  26: "din#1", 27: "name1#1", 28: "designation1#1", 29: "DateOfSigningOfBoard#1",
  30: "dateOfSigningOfReports", 31: "whetherAnnualGeneralMeeting", 32: "ifyesDateOfAGM", 33: "dueDateOfAGM",
  34: "whetherAnyExtension", 35: "SRNOfGNL1", 36: "dueDateOfAGM1",
  38: "WhetherCompanyIsSubsidiary", 39: "CINOfHoldingCompany", 40: "nameOfHolding", 41: "provisionPursuant",
  42: "whetherCompanyHasSubsidiary", 43: "SRNOfFormADT1", 44: "numberAuditors", 45: "incomeTaxOfAuditor",
  46: "categoryOfAuditor", 47: "membershipNumberOfAuditor", 48: "nameOfTheAuditor", 49: "addressLine1_Auditor", 50: "addressLine2_Auditor",
  51: "country_Auditor", 52: "pinCode_Auditor", 53: "area_locality_Auditor", 54: "city_Auditor",
  55: "district_Auditor", 56: "state_Auditor", 57: "nameOfMember", 58: "membershipNumber_Auditor",
  59: "InsuranceOrNBFC", 60: "whetherSchedule3", 61: "whetherConsolidated", 62: "WhetherCompanyisMaintainingBooks",
  63: "addressLineSecond2", 64: "addressLine2", 65: "Country2", 66: "pinCode2", 67: "Area2", 68: "area_text2",
  69: "city2", 70: "district2", 71: "state2", 72: "nameOfServiceProvider", 73: "internetProtocolAddress",
  74: "locationofServiceProvider", 75: "whetherBooksOfAccount", 76: "addressAsProvided",
  77: "FiguresAtEndOfCurrentReporting",
  87: "outstandingDuesOfMicroEnterprisesCurrent", 88: "outstandingDuesOfOtherMicroEnterprisesCurrent",
  245: "Other13", 266: "Other18", 291: "Other25", 312: "Other30",
  317: "Whether_maintenance", 318: "segIICurrentTo", 327: "netGainOrLossOnInvestmentSaleCurrent",
  390: "TotalNumberProductService123", 391: "ProductCategory1", 392: "DescriptionOfTheProduct2",
  393: "HighestContribuProduct44", 394: "DescriptionOftheProduct1223", 395: "TurnoverOfTheRupees3",
  396: "DetailstableLAstcolumn", 397: "Whether_any_transactions_entered", 398: "segmentIVradioIa",
  399: "segmentIVradioIc", 400: "csrApplicability", 401: "segmentVradio1",
};
/** Consecutive ids, starting at `id`, for a run of controls that share a prefix. */
const run = (id: number, prefix: string, numbers: number[]) => numbers.forEach((n, i) => { map[id + i] = prefix + n; });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// Balance sheet and its schedules, current year only: MCA prefills the previous year.
run(78, "FiguresAtEndOfCurrentReporting", [1, 2, 3, 4, 6, 7, 8, 9, 10]);
run(89, "FiguresAtEndOfCurrentReporting", [12, 13, 14, ...range(16, 30)]);
run(108, "currentReportingPeriod", [1, ...range(3, 11)]);
run(118, "currentReportingPeriodB", range(1, 7));
run(125, "currentReportingPeriodC", [1, ...range(3, 9)]);
run(133, "currentReportingPeriodD", [1, ...range(3, 9)]);

["amountOfIssueForContracts", "shareApplicationMoney1", "shareApplicationMoney2", "shareApplicationMoney3",
  "shareApplicationMoney4", "paidUpCapital1", "paidUpPercentage6", "paidUpCapital2", "paidUpPercentage7",
  "numberOfShares", "depositsAcceptedOrRenewed", "depositsMaturedAndClaimed1", "depositsMaturedAndClaimed2",
  "depositsMatured", "unclaimedMatured", "debenturesClaimed", "interestOnDepositsAccrued", "unpaidDividend",
  "investmenetInSubsidiary", "invisementInGov", "capitalReserve", "amountDueForTransfer", "interCorporateDeposits",
  "grossValueOfTransaction", "capitalSubsidiesOrGrants", "callsUnpaidByDirectors", "callsUnpaidByOthers",
  "forfeitedShares", "forfeitedSharesReissued", "borrowingFromForeign", "borrowingFromForeign1",
  "interCorporateBorrowings1", "interCorporateBorrowings2", "commercialPaper", "conversionOfWarrants1",
  "conversionOfWarrants2", "conversionOfWarrants3", "warrantsIssued1", "warrantsIssued2", "defaultInPayment1",
  "defaultInPayment2", "whetherAnyOperating", "netWorthOfCompany", "numberOfShareholders", "secureLoan",
  "grossPropertyPlant", "depreciationAndAmortization", "miscellaneousExpenditure", "unhedgedForeign",
].forEach((name, i) => { map[148 + i] = name; });

// Share capital: four columns a row. The four "other, specify" ids sit between rows.
const shareRows = (id: number, rows: number[]) => rows.forEach((row, i) =>
  ["noOfShares_shareCapRaise", "totNominalAmtCapRaise", "totPaidupAmtCapRaise", "totPremCapRaise"]
    .forEach((column, j) => { map[id + i * 4 + j] = column + row; }));
shareRows(197, range(2, 13));
shareRows(246, range(14, 18));
shareRows(267, [19]);
shareRows(271, range(21, 25));
shareRows(292, range(26, 30));
shareRows(313, [31]);

run(319, "revenueFromOperationsCurrent", range(1, 8));
run(328, "revenueFromOperationsCurrent", [...range(9, 38), 40, 41]);
run(361, "PartC", range(1, 7));
run(368, "Part2CR", range(1, 10));
["Proposed_Dividend", "paidupper", "a_basic", "b_dilut", "Income_in_foreign_currency", "Exp_in_foreign_currency",
  "Revenue_sub", "rent_paid", "Consumptionofstores", "Grossvalue", "BadDebts", "contributionUnderSection182",
].forEach((name, i) => { map[378 + i] = name; });

export const AOC4_MAP: Readonly<Record<number, string>> = map;
/** One of these shows, depending on the kind of user signed in. */
export const CIN_NAMES = ["CIN_Number_Professional_User", "CINofCompany", "CIN_Number_Other_User"];
